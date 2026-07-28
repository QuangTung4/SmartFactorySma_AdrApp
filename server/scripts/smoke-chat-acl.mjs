/**
 * Smoke: conversation ACL + direct M↔CEO.
 * Usage: node scripts/smoke-chat-acl.mjs [baseUrl]
 * Needs API on :3001 and demo users (manager1, ceo, worker1, checker1 / 123456).
 */
const BASE = process.argv[2] || "http://127.0.0.1:3001";

async function login(username) {
  const r = await fetch(`${BASE}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username, password: "123456" }),
  });
  const j = await r.json();
  if (!r.ok) throw new Error(`login ${username}: ${j.error || r.status}`);
  return j;
}

async function getJson(path) {
  const r = await fetch(`${BASE}${path}`);
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`${path}: ${j.error || r.status}`);
  return j;
}

async function postJson(path, body) {
  const r = await fetch(`${BASE}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const j = await r.json().catch(() => ({}));
  return { ok: r.ok, status: r.status, body: j };
}

function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

async function main() {
  console.log("smoke-chat-acl →", BASE);
  const manager = await login("manager1");
  const ceo = await login("ceo");
  const mid = manager.userId ?? manager.user?.userId;
  const cid = ceo.userId ?? ceo.user?.userId;
  assert(mid && cid, "missing userIds from login");

  const mConvs = await getJson(`/api/manager/conversations?userId=${mid}`);
  const cConvs = await getJson(`/api/manager/conversations?userId=${cid}`);
  assert(Array.isArray(mConvs) && Array.isArray(cConvs), "conversations not arrays");

  const mInc = mConvs.filter((x) => (x.conversationKind || "incident") === "incident");
  const badPass = mInc.find((x) => String(x.checkPass || "").toLowerCase() === "checker");
  assert(!badPass, `manager saw checker incident ${badPass?.incidentId}`);

  const dm = await postJson("/api/chat/direct", { userId: mid, peerUserId: cid });
  assert(dm.ok, `create direct failed: ${dm.body.error || dm.status}`);
  const convId = dm.body.conversationId;
  assert(convId, "no conversationId");

  const send = await postJson(`/api/manager/conversations/${convId}/messages`, {
    userId: mid,
    text: `smoke ${Date.now()}`,
    sourceLang: "vi",
  });
  assert(send.ok, `send DM failed: ${send.body.error || send.status}`);

  const peers = await getJson(`/api/chat/direct-peers?userId=${mid}`);
  assert(peers.some((p) => Number(p.userId) === Number(cid)), "ceo not in manager peers");

  console.log("OK — manager scoped, DM create/send, peers list");
}

main().catch((e) => {
  console.error("FAIL", e.message);
  process.exit(1);
});
