import { Server } from "socket.io";

const TYPING_TIMEOUT_MS = 3000;

/** @type {import("socket.io").Server | null} */
let ioRef = null;

/**
 * Attach Socket.IO chat + typing rooms to an HTTP server (same port as Express).
 * Rooms: incident:{id}, zone:{id}, user:{id}, managers
 */
export function attachChatSocket(httpServer) {
  const io = new Server(httpServer, {
    cors: { origin: true, credentials: true },
    path: "/socket.io",
  });
  ioRef = io;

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

    socket.on("join:zone", (payload = {}) => {
      const zoneId = String(payload.zoneId || "");
      if (!zoneId) return;
      socket.join(`zone:${zoneId}`);
      socket.data.zoneId = zoneId;
      if (payload.userId != null) socket.data.userId = payload.userId;
    });

    socket.on("leave:zone", (payload = {}) => {
      const zoneId = String(payload.zoneId || socket.data.zoneId || "");
      if (!zoneId) return;
      socket.leave(`zone:${zoneId}`);
    });

    socket.on("join:managers", () => {
      socket.join("managers");
      socket.data.userType = socket.data.userType || "admin";
    });

    socket.on("join:user", (payload = {}) => {
      const userId = payload.userId ?? socket.data.userId;
      if (userId == null) return;
      socket.join(`user:${userId}`);
      socket.data.userId = userId;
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

/** @deprecated use attachChatSocket */
export const attachTypingSocket = attachChatSocket;

export function getChatIo() {
  return ioRef;
}

/**
 * @param {{
 *   incidentId: string|number,
 *   conversationId?: string|number|null,
 *   zoneId?: string|number|null,
 *   message: object,
 *   preview?: object,
 * }} payload
 */
export function emitMessageNew(payload) {
  const io = ioRef;
  if (!io) return;
  const incidentId = String(payload.incidentId);
  const zoneId = payload.zoneId != null ? String(payload.zoneId) : null;
  const body = {
    incidentId,
    conversationId: payload.conversationId != null ? String(payload.conversationId) : null,
    zoneId,
    message: payload.message,
    preview: payload.preview || null,
  };
  // Incident room (open thread) + zone (tablet dock) + managers (web)
  io.to(`incident:${incidentId}`).emit("message:new", body);
  if (zoneId) {
    io.to(`zone:${zoneId}`).emit("message:new", body);
    io.to(`zone:${zoneId}`).emit("conversation:updated", body);
  }
  io.to("managers").emit("conversation:updated", body);
  io.to("managers").emit("message:new", body);
}

/**
 * @param {{
 *   incidentId: string|number,
 *   conversationId?: string|number|null,
 *   zoneId?: string|number|null,
 *   incidentStatus?: string,
 *   isActive?: boolean,
 *   message?: object|null,
 * }} payload
 */
export function emitIncidentResolved(payload) {
  const io = ioRef;
  if (!io) return;
  const incidentId = String(payload.incidentId);
  const zoneId = payload.zoneId != null ? String(payload.zoneId) : null;
  const body = {
    incidentId,
    conversationId: payload.conversationId != null ? String(payload.conversationId) : null,
    zoneId,
    incidentStatus: payload.incidentStatus || "resolved",
    isActive: payload.isActive === false ? false : Boolean(payload.isActive),
    message: payload.message || null,
  };
  io.to(`incident:${incidentId}`).emit("incident:resolved", body);
  if (zoneId) io.to(`zone:${zoneId}`).emit("conversation:updated", body);
  io.to("managers").emit("conversation:updated", body);
  io.to("managers").emit("incident:resolved", body);
}
