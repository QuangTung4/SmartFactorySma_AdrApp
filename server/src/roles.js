/**
 * Role helpers: 4 user types + 3 permission tiers + chat matrix.
 */
export const USER_TYPES = {
  WORKER: "worker",
  MANAGER: "manager",
  CHECKER: "checker",
  CEO: "ceo",
};

/** Legacy aliases accepted on login / old clients */
export function normalizeUserType(raw) {
  const t = String(raw || "").toLowerCase();
  if (t === "admin") return USER_TYPES.CEO;
  if (t === "tablet") return USER_TYPES.WORKER;
  return t;
}

export function permissionTier(userType) {
  const t = normalizeUserType(userType);
  if (t === USER_TYPES.WORKER || t === USER_TYPES.CHECKER) return "shopfloor";
  if (t === USER_TYPES.MANAGER) return "supervise";
  if (t === USER_TYPES.CEO) return "executive";
  return null;
}

export function isAndroidRole(userType) {
  const t = normalizeUserType(userType);
  return t === USER_TYPES.WORKER || t === USER_TYPES.CHECKER;
}

export function isWebRole(userType) {
  const t = normalizeUserType(userType);
  return t === USER_TYPES.MANAGER || t === USER_TYPES.CEO;
}

export function checkPassForRole(userType) {
  const t = normalizeUserType(userType);
  if (t === USER_TYPES.CHECKER) return "checker";
  if (t === USER_TYPES.WORKER) return "worker";
  return null;
}

/**
 * Chat pairs allowed (bidirectional).
 * W↔M, M↔CEO, C↔CEO
 */
export function canChat(senderType, peerType) {
  const a = normalizeUserType(senderType);
  const b = normalizeUserType(peerType);
  const pair = new Set([a, b]);
  if (pair.has(USER_TYPES.WORKER) && pair.has(USER_TYPES.MANAGER) && pair.size === 2) return true;
  if (pair.has(USER_TYPES.MANAGER) && pair.has(USER_TYPES.CEO) && pair.size === 2) return true;
  if (pair.has(USER_TYPES.CHECKER) && pair.has(USER_TYPES.CEO) && pair.size === 2) return true;
  return false;
}
