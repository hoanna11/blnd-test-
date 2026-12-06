const express = require("express");
const http = require("http");
const { Server } = require("socket.io");
const crypto = require("crypto");
const path = require("path");

const app = express();
const server = http.createServer(app);
const io = new Server(server);
app.use(express.static(path.join(__dirname, "public")));

const rooms = new Map();
const sessions = new Map();

function code() {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let out = "";
  for (let i=0;i<6;i++) out += chars[crypto.randomInt(chars.length)];
  return out;
}
function token() { return crypto.randomBytes(24).toString("hex"); }
function normalize(s) {
  return String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g,"")
    .toLowerCase().trim().replace(/[’']/g,"'").replace(/[^\p{L}\p{N}]+/gu," ");
}
function hashPin(pin, salt) {
  return crypto.scryptSync(pin, salt, 32).toString("hex");
}
function safeRoom(room) {
  return {
    code: room.code,
    round: room.round,
    active: room.active,
    winner: room.winner,
    players: [...room.players.values()].map(p => ({id:p.id,name:p.name,score:p.score,connected:p.connected})).sort((a,b)=>b.score-a.score || a.name.localeCompare(b.name,"fr")),
    history: room.history.slice(-30)
  };
}
function emitState(room) {
  io.to(room.code).emit("public-state", safeRoom(room));
  if (room.adminSocket) io.to(room.adminSocket).emit("admin-state", {
    ...safeRoom(room),
    submissions: room.submissions.slice(-50),
    answerSet: room.active
  });
}
function roomFor(socket) {
  const s = sessions.get(socket.id);
  if (!s) return null;
  const room = rooms.get(s.room);
  return room ? {s, room} : null;
}
function fail(socket, message) { socket.emit("notice", {type:"error",message}); }

io.on("connection", socket => {
  socket.on("admin-create", ({pin}={}) => {
    if (!/^\d{4}$/.test(String(pin||""))) return fail(socket,"Choisis un code PIN de 4 chiffres.");
    let roomCode;
    do { roomCode = code(); } while (rooms.has(roomCode));
    const salt = crypto.randomBytes(16).toString("hex");
    const room = {code:roomCode,pinSalt:salt,pinHash:hashPin(String(pin),salt),adminSocket:socket.id,
      players:new Map(),active:false,round:0,answerNorm:"",answerDisplay:"",winner:null,submissions:[],history:[]};
    rooms.set(roomCode,room);
    const adminToken = token();
    sessions.set(socket.id,{room:roomCode,role:"admin",token:adminToken});
    socket.join(roomCode);
    socket.emit("admin-created",{code:roomCode,token:adminToken});
    emitState(room);
  });

  socket.on("admin-reconnect", ({roomCode,pin}={}) => {
    const room=rooms.get(String(roomCode||"").toUpperCase());
    if (!room || !/^\d{4}$/.test(String(pin||"")) || hashPin(String(pin),room.pinSalt)!==room.pinHash) return fail(socket,"Code de partie ou PIN incorrect.");
    if (room.adminSocket && room.adminSocket!==socket.id) {
      const old=io.sockets.sockets.get(room.adminSocket);
      if (old) old.disconnect(true);
    }
    room.adminSocket=socket.id;
    sessions.set(socket.id,{room:room.code,role:"admin",token:token()});
    socket.join(room.code);
    socket.emit("admin-created",{code:room.code,reconnected:true});
    emitState(room);
  });

  socket.on("player-join", ({roomCode,name}={}) => {
    const room=rooms.get(String(roomCode||"").toUpperCase());
    const playerName=String(name||"").trim().slice(0,24);
    if (!room) return fail(socket,"Cette partie n'existe pas.");
    if (playerName.length<2) return fail(socket,"Ton pseudo doit contenir au moins 2 caractères.");
    if ([...room.players.values()].some(p=>normalize(p.name)===normalize(playerName))) return fail(socket,"Ce pseudo est déjà utilisé dans cette partie.");
    const id=token().slice(0,12);
    const player={id,name:playerName,score:0,connected:true,socketId:socket.id};
    room.players.set(id,player);
    sessions.set(socket.id,{room:room.code,role:"player",playerId:id});
    socket.join(room.code);
    socket.emit("player-joined",{id,name:playerName,code:room.code});
    room.history.push({text:`${playerName} a rejoint la partie`,detail:"Connexion"});
    emitState(room);
  });

  socket.on("submit-answer", ({answer}={}) => {
    const ctx=roomFor(socket);
    if (!ctx || ctx.s.role!=="player") return fail(socket,"Tu n'es pas connecté comme joueur.");
    const {room,s}=ctx, player=room.players.get(s.playerId);
    if (!player || !room.active) return fail(socket,"Aucune manche n'est en cours.");
    const text=String(answer||"").trim().slice(0,100);
    if (!text) return fail(socket,"Saisis une réponse.");
    if (room.winner) return fail(socket,"Le point de cette manche a déjà été attribué.");
    const correct=normalize(text)===room.answerNorm;
    const entry={player:player.name,answer:text,correct,at:Date.now()};
    room.submissions.push(entry);
    if (correct && !room.winner) {
      room.winner=player.id;
      player.score++;
      room.history.push({text:`${player.name} a trouvé la bonne réponse`,detail:"+1 point · premier"});
      socket.emit("answer-result",{correct:true,message:"Bonne réponse ! Tu as gagné le point."});
    } else {
      room.history.push({text:`Réponse reçue de ${player.name}`,detail:correct?"Bonne réponse":"Réponse incorrecte"});
      socket.emit("answer-result",{correct:false,message:correct?"Bonne réponse, mais un autre joueur a répondu juste avant toi.":"Pas tout à fait ! Tu peux retenter tant que la manche est ouverte."});
    }
    emitState(room);
  });

  socket.on("admin-start-round", ({answer}={}) => {
    const ctx=roomFor(socket);
    if (!ctx || ctx.s.role!=="admin") return fail(socket,"Action réservée à l'administrateur.");
    const a=String(answer||"").trim().slice(0,100);
    if (!a) return fail(socket,"Saisis la bonne réponse avant de lancer la manche.");
    const room=ctx.room;
    room.round++; room.active=true; room.answerDisplay=a; room.answerNorm=normalize(a);
    room.winner=null; room.submissions=[];
    room.history.push({text:`Manche ${room.round} démarrée`,detail:"À vous de jouer !"});
    emitState(room);
  });

  socket.on("admin-end-round", () => {
    const ctx=roomFor(socket);
    if (!ctx || ctx.s.role!=="admin") return fail(socket,"Action réservée à l'administrateur.");
    const room=ctx.room;
    if (!room.active) return;
    room.active=false;
    room.history.push({text:`Manche ${room.round} terminée`,detail:room.winner?"Point attribué":"Aucun point"});
    emitState(room);
    socket.emit("round-answer",{answer:room.answerDisplay});
  });

  socket.on("admin-adjust", ({playerId,delta}={}) => {
    const ctx=roomFor(socket);
    if (!ctx || ctx.s.role!=="admin") return fail(socket,"Action réservée à l'administrateur.");
    const room=ctx.room, p=room.players.get(String(playerId));
    if (!p || ![-1,1].includes(Number(delta))) return fail(socket,"Modification impossible.");
    p.score=Math.max(0,p.score+Number(delta));
    room.history.push({text:`Correction du score : ${p.name}`,detail:`${delta>0?"+":""}${delta} point`});
    emitState(room);
  });

  socket.on("admin-kick", ({playerId}={}) => {
    const ctx=roomFor(socket);
    if (!ctx || ctx.s.role!=="admin") return fail(socket,"Action réservée à l'administrateur.");
    const room=ctx.room, p=room.players.get(String(playerId));
    if (!p) return;
    const target=io.sockets.sockets.get(p.socketId);
    if (target) { sessions.delete(target.id); target.emit("kicked"); target.leave(room.code); }
    room.players.delete(p.id);
    room.history.push({text:`${p.name} a été retiré de la partie`,detail:"Retiré par l'animateur"});
    emitState(room);
  });

  socket.on("disconnect", () => {
    const ctx=roomFor(socket);
    if (!ctx) { sessions.delete(socket.id); return; }
    const {room,s}=ctx;
    sessions.delete(socket.id);
    if (s.role==="admin") {
      if (room.adminSocket===socket.id) room.adminSocket=null;
    } else {
      const p=room.players.get(s.playerId);
      if (p) p.connected=false;
    }
    emitState(room);
  });
});

const PORT=process.env.PORT||3000;
server.listen(PORT,()=>console.log(`Blind Test prêt sur http://localhost:${PORT}`));
