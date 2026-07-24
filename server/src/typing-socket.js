/** Re-export chat socket (typing + message events). */
export {
  attachChatSocket,
  attachTypingSocket,
  getChatIo,
  emitMessageNew,
  emitIncidentResolved,
} from "./chat-socket.js";
