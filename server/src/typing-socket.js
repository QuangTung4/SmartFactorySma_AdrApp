import { Server } from "socket.io";

const TYPING_TIMEOUT_MS = 3000;

/**
 * Attach Socket.IO typing rooms to an HTTP server (same port as Express).
 * Room: incident:{incidentId}
 * Client → typing:start | typing:stop
 * Server → typing { incidentId, userId, username, userType, isTyping }
 */
export function attachTypingSocket(httpServer) {
  const io = new Server(httpServer, {
    cors: { origin: true, credentials: true },
    path: "/socket.io",
  });

  /** @type {Map<string, ReturnType<typeof setTimeout>>} */
  const timers = new Map();

  function timerKey(incidentId, userId) {
    return `${incidentId}:${userId}`;
  }

  function clearTypingTimer(incidentId, userId) {
    const key = timerKey(incidentId, userId);
    const t = timers.get(key);
    if (t) {
      clearTimeout(t);
      timers.delete(key);
    }
  }

  function broadcastTyping(socket, payload) {
    const incidentId = String(payload.incidentId || "");
    if (!incidentId) return;
    const room = `incident:${incidentId}`;
    socket.to(room).emit("typing", {
      incidentId,
      userId: payload.userId ?? null,
      username: payload.username || "",
      userType: payload.userType || "",
      isTyping: Boolean(payload.isTyping),
    });
  }

  function scheduleAutoStop(socket, incidentId, userId, username, userType) {
    clearTypingTimer(incidentId, userId);
    const key = timerKey(incidentId, userId);
    timers.set(
      key,
      setTimeout(() => {
        timers.delete(key);
        broadcastTyping(socket, {
          incidentId,
          userId,
          username,
          userType,
          isTyping: false,
        });
      }, TYPING_TIMEOUT_MS),
    );
  }

  io.on("connection", (socket) => {
    socket.on("join", (payload = {}) => {
      const incidentId = String(payload.incidentId || "");
      if (!incidentId) return;
      socket.join(`incident:${incidentId}`);
      socket.data.incidentId = incidentId;
      socket.data.userId = payload.userId ?? null;
      socket.data.username = payload.username || "";
      socket.data.userType = payload.userType || "";
    });

    socket.on("leave", (payload = {}) => {
      const incidentId = String(payload.incidentId || socket.data.incidentId || "");
      if (!incidentId) return;
      const userId = payload.userId ?? socket.data.userId;
      clearTypingTimer(incidentId, userId);
      broadcastTyping(socket, {
        incidentId,
        userId,
        username: socket.data.username,
        userType: socket.data.userType,
        isTyping: false,
      });
      socket.leave(`incident:${incidentId}`);
    });

    socket.on("typing:start", (payload = {}) => {
      const incidentId = String(payload.incidentId || "");
      if (!incidentId) return;
      const userId = payload.userId ?? socket.data.userId;
      const username = payload.username || socket.data.username || "";
      const userType = payload.userType || socket.data.userType || "";
      socket.join(`incident:${incidentId}`);
      broadcastTyping(socket, {
        incidentId,
        userId,
        username,
        userType,
        isTyping: true,
      });
      scheduleAutoStop(socket, incidentId, userId, username, userType);
    });

    socket.on("typing:stop", (payload = {}) => {
      const incidentId = String(payload.incidentId || "");
      if (!incidentId) return;
      const userId = payload.userId ?? socket.data.userId;
      clearTypingTimer(incidentId, userId);
      broadcastTyping(socket, {
        incidentId,
        userId,
        username: payload.username || socket.data.username || "",
        userType: payload.userType || socket.data.userType || "",
        isTyping: false,
      });
    });

    socket.on("disconnect", () => {
      const incidentId = socket.data.incidentId;
      const userId = socket.data.userId;
      if (incidentId) {
        clearTypingTimer(incidentId, userId);
        broadcastTyping(socket, {
          incidentId,
          userId,
          username: socket.data.username,
          userType: socket.data.userType,
          isTyping: false,
        });
      }
    });
  });

  return io;
}
