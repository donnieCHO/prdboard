import * as F from "./fb.js?v=25180085";
import { $, $$, esc, store, timeAgo, toast, goodPassword, ICON } from "./util.js?v=25180085";

const { enabled, P } = F;
const PRDS = window.PRDS || [];
const TRACKS = window.TRACKS || { B: { label: "TRACK B", name: "" } };
const trackOf = d => d.track || "B";
const byId = Object.fromEntries(PRDS.map(p => [p.id, p]));

const S = {
  uid: null, filter: "all", q: "", track: "all",
  prd: {},            // Firestore prds 문서 (실시간)
  likeCount: {}, myLike: {}, commentCount: {},
  author: {},         // prdId -> 이 브라우저가 작성자로 확인되었는지
  openId: null, tab: "doc", comments: [], apps: [], unsub: [],
  replyFor: null,     // {root, to:{name,org}|null}
  editing: null,      // 수정 중인 덧글 id
  applyOpen: false, applyEdit: false, pwChange: false,
  draft: {}, docCache: {}, busy: false, usedDefault: {},
  sort: "base", newApps: {}, finalEdit: false, req: { kind: "", prdId: "" },
};
// 이 브라우저에서 작성자로 확인한 PRD 목록(새 신청 표시용). 보안 장치가 아니라 화면 편의용입니다.
const authorOf = () => store.get("prd.authorOf", []);
const rememberAuthor = (id, on) => {
  const a = new Set(authorOf()); on ? a.add(id) : a.delete(id); store.set("prd.authorOf", [...a]);
};
const seenKey = id => `prd.seenApps.${id}`;
const tsMs = t => !t ? 0 : t.toMillis ? t.toMillis() : typeof t === "number" ? t : Date.parse(t) || 0;

const me = () => store.get("prd.me", { org: "", name: "" });
const saveMe = (org, name) => store.set("prd.me", { org, name });
const kind = t => t.includes("교사") && t.includes("학생") ? "b" : t.includes("학생") ? "s" : "t";
const audText = t => ({ t: "교사용", s: "학생용", b: "교사·학생" })[kind(t)];
const teamOf = id => {
  const t = (S.prd[id] && S.prd[id].team) || {};
  return { status: t.status || "closed", capacity: t.capacity || 3, members: t.members || [], teamName: t.teamName || "" };
};
const len = (s, lo, hi) => s.length >= lo && s.length <= hi;

/* ---------------- 카드 ---------------- */
function teamBtn(id) {
  const t = teamOf(id), n = 1 + t.members.length;
  const st = S.prd[id] ? t.status : "none";
  const word = { open: "모집 중", finalized: "확정", ended: "마감", closed: "", none: "" }[st];
  const label = { open: "팀 모집 중", finalized: "팀 확정", ended: "팀 모집 마감", closed: "팀 모집 전", none: "팀" }[st];
  return `<button class="chipbtn team ${st}" data-open="${id}" data-tab="team" aria-label="${label}, ${n}/${t.capacity}명. 팀 구성 보기">${ICON.team}<span>${n}/${t.capacity}</span>${word ? `<em>${word}</em>` : ""}</button>`;
}
function likeBtn(id, cls = "") {
  const n = S.likeCount[id] ?? 0, on = !!S.myLike[id];
  return `<button class="chipbtn ${on ? "liked" : ""} ${cls}" data-like="${id}" aria-pressed="${on}" aria-label="좋아요 ${n}개" ${enabled ? "" : "disabled"}>${ICON.heart}<span>${n}</span></button>`;
}
/* ---------------- 트랙 ---------------- */
const trkTag = d => `<span class="trk ${trackOf(d)}">${esc((TRACKS[trackOf(d)] || {}).label || trackOf(d))}</span>`;
function renderTracks() {
  const c = k => PRDS.filter(d => k === "all" || trackOf(d) === k).length;
  $("#tracks").innerHTML = [["all", "<b>전체</b>"]]
    .concat(Object.entries(TRACKS).map(([k, v]) => [k, `<b>${esc(v.label)}</b>${esc(v.name)}`]))
    .map(([k, h]) => `<button data-track="${k}" aria-pressed="${k === S.track}">${h}<em>${c(k)}편</em></button>`).join("");
}
function setTrack(k) {
  S.track = TRACKS[k] || k === "all" ? k : "all"; store.set("prd.track", S.track);
  renderTracks(); renderCards();
}

function renderCards() {
  const inTrack = PRDS.filter(d => S.track === "all" || trackOf(d) === S.track);
  const n = { all: inTrack.length };
  ["교사", "학생", "교사·학생"].forEach(k => { n[k] = inTrack.filter(d => d.target.includes(k)).length; });
  $$("[data-count]").forEach(el => { el.textContent = `${n[el.dataset.count]}편`; });
  const list = inTrack.filter(d =>
    (S.filter === "all" || d.target.includes(S.filter)) &&
    (!S.q || [d.org, d.name, d.title, d.concept, d.feature, d.target_note].join(" ").toLowerCase().includes(S.q)));
  const order = PRDS.map(p => p.id);
  const sorters = {
    likes: (a, b) => (S.likeCount[b.id] || 0) - (S.likeCount[a.id] || 0),
    comments: (a, b) => (S.commentCount[b.id] || 0) - (S.commentCount[a.id] || 0),
    recent: (a, b) => order.indexOf(b.id) - order.indexOf(a.id),
  };
  if (sorters[S.sort]) list.sort((a, b) => sorters[S.sort](a, b) || order.indexOf(a.id) - order.indexOf(b.id));
  $("#grid").innerHTML = list.length ? list.map(d => `
    <article class="card glass">
      <div class="top">${trkTag(d)}<span class="org">${esc(d.org)}</span><span class="name">${esc(d.name)}</span>${isNew(d) ? '<span class="new" title="새로 추가된 PRD">NEW</span>' : ""}<span class="aud ${kind(d.target)}">${audText(d.target)}</span></div>
      <h2>${esc(d.title)}</h2>
      <dl class="facts">
        <div><dt>컨셉</dt><dd>${esc(d.concept)}</dd></div>
        <div><dt>대상</dt><dd>${esc(d.target_note)}</dd></div>
        <div><dt>특징</dt><dd>${esc(d.feature)}</dd></div>
      </dl>
      <div class="stats">
        ${likeBtn(d.id)}
        <button class="chipbtn" data-open="${d.id}" data-tab="comments" aria-label="덧글 보기">${ICON.chat}<span>${S.commentCount[d.id] ?? 0}</span></button>
        ${teamBtn(d.id)}
        ${S.newApps[d.id] ? `<button class="chipbtn newapp" data-open="${d.id}" data-tab="team">새 신청 ${S.newApps[d.id]}</button>` : ""}
        ${finalDone(d.id) ? `<span class="done-tag" title="최종 결과물 제출 완료">결과물 제출</span>` : ""}
      </div>
      <button class="open" data-open="${d.id}" data-tab="doc">전체 PRD 문서 보기</button>
    </article>`).join("") : `<p class="empty glass">${!inTrack.length && S.track !== "all"
        ? `${esc(TRACKS[S.track].label)} ${esc(TRACKS[S.track].name)} PRD는 아직 올라오지 않았습니다.<br><a class="btn primary" style="margin-top:12px;display:inline-block;text-decoration:none" data-link="${S.track === "A" ? "prdSubmitA" : "prdSubmit"}" href="${esc(currentLink(S.track === "A" ? "prdSubmitA" : "prdSubmit"))}" target="_blank" rel="noopener">${esc(TRACKS[S.track].label)} PRD 제출 폴더 열기</a>`
        : "찾는 과제가 없습니다. 다른 낱말로 찾아보세요."}</p>`;
  const tname = S.track === "all" ? "제출된 과제" : `${TRACKS[S.track].label} ${TRACKS[S.track].name}`;
  $("#tally").textContent = S.filter === "all" && !S.q ? `${tname} ${inTrack.length}편` : `${list.length}편을 찾았습니다`;
}

/* ---------------- 좋아요 ---------------- */
async function toggleLike(id) {
  if (!enabled || !S.uid) return;
  const was = !!S.myLike[id];
  S.myLike[id] = !was; S.likeCount[id] = Math.max(0, (S.likeCount[id] || 0) + (was ? -1 : 1));
  paintLikes();
  try {
    if (was) await F.deleteDoc(P.like(id, S.uid));
    else await F.setDoc(P.like(id, S.uid), { at: F.serverTimestamp() });
  } catch (e) {
    S.myLike[id] = was; S.likeCount[id] = Math.max(0, (S.likeCount[id] || 0) + (was ? 1 : -1));
    paintLikes(); toast("좋아요를 저장하지 못했습니다. 잠시 후 다시 눌러 주세요.");
  }
}
function paintLikes() {
  renderCards();
  if (S.openId) $("#vlike").outerHTML = likeBtn(S.openId).replace("<button", '<button id="vlike"');
}

async function loadCounts() {
  await Promise.all(PRDS.map(async p => {
    try {
      const [l, c, mine] = await Promise.all([
        F.getCountFromServer(P.likes(p.id)),
        F.getCountFromServer(F.query(P.comments(p.id), F.where("status", "==", "visible"))),
        F.getDoc(P.like(p.id, S.uid)),
      ]);
      S.likeCount[p.id] = l.data().count; S.commentCount[p.id] = c.data().count; S.myLike[p.id] = mine.exists();
    } catch { /* 초기 데이터가 없을 때 등 */ }
  }));
  paintLikes();
}

/* ---------------- 원문 시트 ---------------- */
async function openDoc(id, tab = "doc") {
  const d = byId[id]; if (!d) return;
  S.openId = id; S.replyFor = null; S.editing = null; S.applyOpen = false; S.applyEdit = false; S.pwChange = false; S.finalEdit = false; S.comments = []; S.apps = []; S.appsLoaded = false;
  $("#vtitle").textContent = d.title;
  $("#vwho").textContent = `${d.org} ${d.name}`;
  $("#vlike").outerHTML = likeBtn(id).replace("<button", '<button id="vlike"');
  $("#tabComments").textContent = `덧글 ${S.commentCount[id] ?? 0}`;
  paintTeamTab();
  $("#vdoc").innerHTML = '<p class="hint">원문을 불러오는 중입니다.</p>';
  $("#viewer").classList.add("on"); $("#viewer").setAttribute("aria-hidden", "false");
  document.body.style.overflow = "hidden";
  history.replaceState(null, "", "#" + id);
  setTab(tab);
  $("#vclose").focus();

  loadDoc(id);
  renderCommentsShell(); renderComments(); renderTeam();
  if (!enabled || !S.uid) return;

  try { S.author[id] = (await F.getDoc(P.key(id, S.uid))).exists(); } catch { S.author[id] = false; }
  rememberAuthor(id, S.author[id]);
  if (S.openId !== id) return;
  S.unsub.push(F.onSnapshot(F.query(P.comments(id), F.orderBy("createdAt")), snap => {
    S.comments = snap.docs.map(x => ({ id: x.id, ...x.data({ serverTimestamps: "estimate" }) }));
    S.commentCount[id] = S.comments.filter(c => c.status === "visible").length;
    $("#tabComments").textContent = `덧글 ${S.commentCount[id]}`;
    renderComments(); renderCards();
  }, () => {}));
  S.unsub.push(F.onSnapshot(F.query(P.apps(id), F.orderBy("at")), snap => {
    S.apps = snap.docs.map(x => ({ id: x.id, ...x.data({ serverTimestamps: "estimate" }) }));
    S.appsLoaded = true;
    markAppsSeen();
    renderTeam();
  }, () => {}));
  renderComments(); renderTeam();
}
async function loadDoc(id) {
  try {
    if (!S.docCache[id]) {
      const r = await fetch(`docs/${id}.html?v=25180085`);
      if (!r.ok) throw new Error(r.status);
      S.docCache[id] = await r.text();
    }
    if (S.openId === id) $("#vdoc").innerHTML = S.docCache[id];
  } catch {
    if (S.openId === id) $("#vdoc").innerHTML = '<p class="hint">원문을 불러오지 못했습니다. 인터넷 연결을 확인한 뒤 다시 열어 주세요.</p>';
  }
}
function closeDoc() {
  S.unsub.forEach(u => u()); S.unsub = []; S.openId = null;
  $("#viewer").classList.remove("on"); $("#viewer").setAttribute("aria-hidden", "true");
  document.body.style.overflow = "";
  history.replaceState(null, "", location.pathname + location.search);
}
function markAppsSeen() {
  const id = S.openId;
  if (!id || S.tab !== "team" || !S.author[id] || !S.appsLoaded) return;
  const last = Math.max(0, ...S.apps.map(a => tsMs(a.at)));
  store.set(seenKey(id), Math.max(last, store.get(seenKey(id), 0)));
  if (S.newApps[id]) { S.newApps[id] = 0; renderCards(); }
}
function setTab(tab) {
  S.tab = tab;
  const btns = $$("#tabs button");
  btns.forEach((b, i) => {
    const on = b.dataset.tab === tab;
    b.setAttribute("aria-selected", on);
    if (on) $("#tabs .thumb").style.transform = `translateX(${i * 100}%)`;
  });
  ["doc", "comments", "team"].forEach(t => { $("#pane-" + t).hidden = t !== tab; });
  $("#paper").scrollTop = 0;
  markAppsSeen();
}

/* ---------------- 덧글 ---------------- */
function idForm(prefix) {
  const m = me();
  return `<div class="row">
    <input class="in" data-f="org" data-draft="${prefix}-org" maxlength="30" placeholder="소속 (예: 동산초)" value="${esc(m.org)}" aria-label="소속">
    <input class="in" data-f="name" data-draft="${prefix}-name" maxlength="20" placeholder="이름" value="${esc(m.name)}" aria-label="이름">
  </div>`;
}
function renderCommentsShell() {
  const pane = $("#pane-comments");
  if (!enabled) { pane.innerHTML = '<p class="hint">덧글 기능은 아직 연결 전입니다.</p>'; return; }
  pane.innerHTML = `
    <h3 class="sec-title">덧글</h3>
    <form class="form" data-kind="new">
      ${idForm("new")}
      <textarea class="in" data-f="body" data-draft="new-body" maxlength="500" placeholder="이 설계서에 대한 생각을 남겨 주세요. 학생 개인정보는 쓰지 않습니다." aria-label="덧글 내용"></textarea>
      <div class="actions"><span class="counter" data-counter>0/500</span><button class="btn primary" type="submit">덧글 남기기</button></div>
    </form>
    <div id="clist"></div>`;
  restoreDrafts(pane);
}
function cHTML(c, top) {
  const mine = c.uid === S.uid, author = !!S.author[S.openId];
  if (c.status === "deleted") return `<div class="c"><p class="gone">삭제된 덧글입니다.</p></div>`;
  if (c.status === "hidden" && !author) return `<div class="c"><p class="gone">숨겨진 덧글입니다.</p></div>`;
  const who = `<div class="who"><b>${esc(c.name)}</b><span class="o">${esc(c.org)}</span>${c.isPrdAuthor ? '<span class="badge">작성자</span>' : ""}<time>${timeAgo(c.createdAt)}${c.editedAt ? " · 수정됨" : ""}</time></div>`;
  if (S.editing === c.id) {
    return `<div class="c">${who}
      <form class="form" data-kind="edit" data-id="${c.id}">
        <textarea class="in" data-f="body" data-draft="edit-${c.id}" maxlength="500" aria-label="덧글 수정">${esc(c.body)}</textarea>
        <div class="actions"><span class="counter" data-counter></span><button class="btn" type="button" data-act="cancel-edit">취소</button><button class="btn primary" type="submit">수정 저장</button></div>
      </form></div>`;
  }
  const at = c.replyTo && c.replyTo.name ? `<span class="at">@${esc(c.replyTo.name)}</span>` : "";
  const hidden = c.status === "hidden";
  const ops = [];
  if (!hidden) ops.push(`<button data-act="reply" data-root="${top.id}" data-cid="${c.id}">답글</button>`);
  if (!hidden && mine) ops.push(`<button data-act="edit" data-cid="${c.id}">수정</button>`, `<button data-act="del" data-cid="${c.id}">삭제</button>`);
  if (author && !hidden) ops.push(`<button data-act="hide" data-cid="${c.id}">숨기기</button>`);
  if (author && hidden) ops.push(`<button data-act="unhide" data-cid="${c.id}">다시 보이기</button>`);
  return `<div class="c">${who}
    <p class="body ${hidden ? "faded" : ""}">${at}${esc(c.body)}</p>
    ${hidden ? '<p class="gone">숨긴 덧글입니다. 다른 분에게는 내용이 보이지 않습니다.</p>' : ""}
    ${enabled && S.uid ? `<div class="ops">${ops.join("")}</div>` : ""}</div>`;
}
function renderComments() {
  const box = $("#clist"); if (!box) return;
  const tops = S.comments.filter(c => c.depth === 0);
  const kids = id => S.comments.filter(c => c.depth === 1 && c.parentId === id);
  if (!tops.length) { box.innerHTML = '<p class="hint" style="margin-top:16px">아직 덧글이 없습니다. 첫 덧글을 남겨 보세요.</p>'; return; }
  box.innerHTML = tops.map(t => {
    const rs = kids(t.id);
    const rf = S.replyFor && S.replyFor.root === t.id ? `
      <form class="form reply-form" data-kind="reply" data-root="${t.id}">
        ${S.replyFor.to ? `<p class="hint">@${esc(S.replyFor.to.name)}님에게 답글</p>` : ""}
        ${idForm("reply")}
        <textarea class="in" data-f="body" data-draft="reply-${t.id}" maxlength="500" placeholder="답글을 남겨 주세요." aria-label="답글 내용"></textarea>
        <div class="actions"><span class="counter" data-counter>0/500</span><button class="btn" type="button" data-act="cancel-reply">취소</button><button class="btn primary" type="submit">답글 남기기</button></div>
      </form>` : "";
    return `<div class="thread">${cHTML(t, t)}${rs.length || rf ? `<div class="replies">${rs.map(r => cHTML(r, t)).join("")}${rf}</div>` : ""}</div>`;
  }).join("");
  restoreDrafts(box);
}
function readIdent(form) {
  const org = $('[data-f="org"]', form).value.trim(), name = $('[data-f="name"]', form).value.trim();
  if (!len(org, 1, 30)) { toast("소속을 1~30자로 적어 주세요."); return null; }
  if (!len(name, 1, 20)) { toast("이름을 1~20자로 적어 주세요."); return null; }
  saveMe(org, name);
  return { org, name };
}
async function addComment(form, parent) {
  const id = S.openId, ident = readIdent(form); if (!ident) return;
  const body = $('[data-f="body"]', form).value.trim();
  if (!len(body, 1, 500)) { toast("내용을 1~500자로 적어 주세요."); return; }
  const data = {
    parentId: parent ? parent.root : null, depth: parent ? 1 : 0, replyTo: parent && parent.to ? parent.to : null,
    uid: S.uid, org: ident.org, name: ident.name, body, status: "visible",
    createdAt: F.serverTimestamp(), editedAt: null, isPrdAuthor: !!S.author[id],
  };
  try {
    await F.addDoc(P.comments(id), data);
  } catch (e) {
    if (F.isDenied(e) && data.isPrdAuthor) {        // 작성자 확인이 풀린 경우 일반 덧글로 다시 시도
      S.author[id] = false; data.isPrdAuthor = false;
      try { await F.addDoc(P.comments(id), data); } catch { toast("덧글을 저장하지 못했습니다."); return; }
    } else { toast("덧글을 저장하지 못했습니다. 잠시 후 다시 시도해 주세요."); return; }
  }
  const key = parent ? `reply-${parent.root}` : "new-body";
  delete S.draft[key];
  if (parent) { S.replyFor = null; renderComments(); }
  else { $('[data-f="body"]', form).value = ""; updateCounter(form); }
  toast(parent ? "답글을 남겼습니다." : "덧글을 남겼습니다.");
}
async function commentAct(act, el) {
  const id = S.openId, cid = el.dataset.cid, c = S.comments.find(x => x.id === cid);
  if (act === "reply") {
    const root = el.dataset.root;
    S.replyFor = { root, to: c && c.depth === 1 ? { name: c.name, org: c.org } : null };
    renderComments(); const f = $(`form[data-kind="reply"] textarea`); if (f) f.focus(); return;
  }
  if (act === "cancel-reply") { S.replyFor = null; renderComments(); return; }
  if (act === "edit") { S.editing = cid; renderComments(); return; }
  if (act === "cancel-edit") { S.editing = null; renderComments(); return; }
  try {
    if (act === "del") {
      if (!confirm("이 덧글을 삭제할까요? 답글은 그대로 남습니다.")) return;
      await F.updateDoc(P.comment(id, cid), { status: "deleted", body: "" });
      toast("덧글을 삭제했습니다.");
    }
    if (act === "hide" || act === "unhide") {
      await F.updateDoc(P.comment(id, cid), { status: act === "hide" ? "hidden" : "visible" });
      toast(act === "hide" ? "덧글을 숨겼습니다." : "덧글을 다시 보이게 했습니다.");
    }
  } catch (e) {
    if (F.isDenied(e) && (act === "hide" || act === "unhide")) authorLost();
    else toast("처리하지 못했습니다. 잠시 후 다시 시도해 주세요.");
  }
}
async function saveEdit(form) {
  const body = $('[data-f="body"]', form).value.trim();
  if (!len(body, 1, 500)) { toast("내용을 1~500자로 적어 주세요."); return; }
  try {
    await F.updateDoc(P.comment(S.openId, form.dataset.id), { body, editedAt: F.serverTimestamp() });
    delete S.draft[`edit-${form.dataset.id}`]; S.editing = null; renderComments(); toast("덧글을 수정했습니다.");
  } catch { toast("수정하지 못했습니다."); }
}

/* ---------------- 팀 ----------------
   규칙: 1번 자리는 PRD 작성자(고정). 다른 교사는 신청만 하고,
   작성자가 신청자 중 (정원-1)명 = 기본 2명을 골라 총 3명이 되면 확정할 수 있다. */
function paintTeamTab() {
  const b = $("#tabTeam"); if (!b || !S.openId) return;
  const t = teamOf(S.openId);
  b.textContent = S.prd[S.openId] ? `팀 ${1 + t.members.length}/${t.capacity}` : "팀";
}
function teamStep(t) {
  const slots = t.capacity - 1;
  if (t.status === "finalized") return 4;
  if (t.status === "open") return t.members.length >= slots ? 3 : 2;
  return 1;
}
function renderTeam() {
  const pane = $("#pane-team"), id = S.openId; if (!id) return;
  if (!enabled) { pane.innerHTML = '<h3 class="sec-title">팀 만들기</h3><p class="hint">팀 만들기 기능은 아직 연결 전입니다.</p>'; return; }
  if (!S.prd[id]) { pane.innerHTML = '<h3 class="sec-title">팀 만들기</h3><p class="hint">운영진이 초기 설정을 마치면 팀 만들기를 쓸 수 있습니다.</p>'; return; }
  const info = byId[id], prd = S.prd[id], t = teamOf(id), author = !!S.author[id];
  const slots = t.capacity - 1, left = Math.max(0, slots - t.members.length);
  const seatNo = uid => t.members.findIndex(m => m.uid === uid) + 2;   // 선정 순서대로 2번, 3번
  const isSel = uid => t.members.some(m => m.uid === uid);
  const mine = S.apps.find(a => a.id === S.uid);
  const step = teamStep(t);

  // 진행 단계
  const steps = [["모집 열기", "작성자"], [`팀원 ${slots}명 선정`, "작성자"], ["팀 확정", "작성자"]]
    .map(([txt], i) => { const n = i + 1, cls = step > n ? "done" : step === n ? "now" : "";
      return `<li class="${cls}"><span>${step > n ? "✓" : n}</span>${txt}</li>`; }).join("");

  // 자리
  const canApply = t.status === "open" && !author && !mine;
  const seatHTML = [];
  seatHTML.push(`<div class="seat filled owner"><span class="no">1</span><div><small>작성자</small><b>${esc(info.name)}</b> <span>${esc(info.org)}</span></div></div>`);
  t.members.forEach((m, i) => {
    const gone = S.appsLoaded && !S.apps.some(a => a.id === m.uid);
    const drop = gone && author && t.status === "open" ? `<button class="btn small" data-act="pick" data-uid="${esc(m.uid)}">자리 비우기</button>` : "";
    seatHTML.push(`<div class="seat filled"><span class="no">${i + 2}</span><div><small>팀원</small><b>${esc(m.name)}</b> <span>${esc(m.org)}</span>${gone ? '<em class="warn">신청을 취소했습니다</em>' : ""}${drop}</div></div>`);
  });
  for (let i = t.members.length; i < slots; i++) {
    const body = canApply ? `<button class="btn small primary" data-act="apply-open">이 팀에 신청하기</button>`
      : `<span>${t.status === "open" ? "작성자가 신청자 중에서 고릅니다" : "빈자리"}</span>`;
    seatHTML.push(`<div class="seat"><span class="no">${i + 2}</span><div><small>팀원</small>${body}</div></div>`);
  }

  const statusText = {
    closed: author ? "아래에서 「팀 만들기 활성화」를 누르면 다른 선생님들이 신청할 수 있습니다." : "작성자가 아직 팀 모집을 열지 않았습니다.",
    open: author
      ? (left ? `신청자 중 ${left}명을 더 고르면 팀을 확정할 수 있습니다.` : "팀원을 모두 골랐습니다. 「팀 확정」을 누르면 팀이 완성됩니다.")
      : `팀원을 모집하고 있습니다. 누구나 신청할 수 있고, 작성자가 신청자 중 ${slots}명을 골라 ${t.capacity}명 팀을 만듭니다.`,
    finalized: `작성자를 포함한 ${1 + t.members.length}명으로 팀 구성이 확정되었습니다.`,
    ended: author ? "팀 모집을 마감했습니다. 다른 선생님은 신청할 수 없습니다. 「다시 모집하기」로 언제든 다시 열 수 있습니다." : "작성자가 팀 모집을 마감했습니다. 이 PRD는 팀원을 받지 않습니다.",
  }[t.status];

  // 신청 영역
  let applyBlock = "";
  if (t.status === "open" && !author) {
    if (mine && !S.applyEdit) {
      applyBlock = `<div class="box"><b>${isSel(S.uid) ? `${seatNo(S.uid)}번 자리 팀원으로 선정되었습니다.` : "신청을 마쳤습니다. 작성자의 선정을 기다려 주세요."}</b>
        <div class="actions" style="justify-content:flex-start;margin-top:10px"><button class="btn small" data-act="apply-edit">신청 내용 수정</button><button class="btn small danger" data-act="apply-cancel">신청 취소</button></div></div>`;
    } else if (S.applyOpen || S.applyEdit) {
      const v = mine || me();
      applyBlock = `<form class="form" data-kind="apply" style="margin:16px 0">
        <p class="hint" style="margin:0">소속과 이름을 적어 신청합니다. 작성자가 신청자 중에서 팀원을 고릅니다.</p>
        <div class="row">
          <input class="in" data-f="org" data-draft="apply-org" maxlength="30" placeholder="소속 (예: 동산초)" value="${esc(v.org || "")}" aria-label="소속">
          <input class="in" data-f="name" data-draft="apply-name" maxlength="20" placeholder="이름" value="${esc(v.name || "")}" aria-label="이름">
        </div>
        <input class="in" data-f="note" data-draft="apply-note" maxlength="100" placeholder="한마디 (선택, 100자 이내)" value="${esc(mine ? mine.note || "" : "")}" aria-label="한마디">
        <div class="actions"><button class="btn" type="button" data-act="apply-close">취소</button><button class="btn primary" type="submit">${mine ? "수정 저장" : "신청하기"}</button></div>
      </form>`;
    } else {
      applyBlock = `<button class="open" data-act="apply-open" style="width:100%;margin:16px 0">팀으로 참여하기</button>`;
    }
  }

  // 신청자 목록
  const apps = t.status !== "closed" && S.apps.length ? `
    <h4 style="margin:22px 0 6px">신청자 ${S.apps.length}명${author && t.status === "open" ? ` <span class="hint">· ${t.members.length}/${slots}명 선정</span>` : ""}</h4>
    <div class="apps">${S.apps.map(a => {
      const sel = isSel(a.id);
      const btn = author && t.status === "open"
        ? `<button class="btn small ${sel ? "" : "primary"}" data-act="pick" data-uid="${a.id}" ${!sel && left === 0 ? "disabled" : ""}>${sel ? "선정 취소" : left === 0 ? "자리 없음" : `${t.members.length + 2}번 자리로 선정`}</button>` : "";
      return `<div class="app ${sel ? "picked" : ""}"><div class="info"><b>${esc(a.name)}</b><span>${esc(a.org)}</span>${a.note ? `<p>${esc(a.note)}</p>` : ""}</div>${sel ? `<span class="sel">${seatNo(a.id)}번 자리</span>` : ""}${btn}</div>`;
    }).join("")}</div>` : (t.status === "open" ? '<p class="hint" style="margin-top:14px">아직 신청자가 없습니다.</p>' : "");

  // 작성자 영역
  let authorBlock;
  if (author) {
    const ctl = {
      closed: `<input class="in" data-f="teamName" data-draft="teamName" maxlength="30" placeholder="팀 이름 (선택)" value="${esc(t.teamName)}" style="flex:1 1 180px" aria-label="팀 이름"><button class="btn primary" data-act="activate">팀 만들기 활성화</button><button class="btn" data-act="end">팀 모집 안 받기</button>`,
      open: `<button class="btn primary" data-act="finalize" ${left ? "disabled" : ""}>팀 확정 (${t.members.length}/${slots}명 선정)</button><button class="btn" data-act="end">모집 마감</button>`,
      finalized: `<button class="btn" data-act="reopen">다시 열기</button>`,
      ended: `<span class="hint">팀 모집을 마감했습니다.</span><button class="btn" data-act="reopen">다시 모집하기</button>`,
    }[t.status];
    authorBlock = `<div class="author-bar"><b>작성자로 확인되었습니다.</b>${ctl}</div>
      ${S.usedDefault[id] && !S.pwChange ? `<div class="box pw-nudge"><b>휴대전화 뒷자리로 들어오셨습니다.</b> 다른 사람이 짐작할 수 있으니 영문과 숫자를 섞은 비밀번호로 바꿔 주세요. <button class="btn small primary" data-act="pw-toggle">지금 바꾸기</button></div>` : ""}
      <div class="actions" style="justify-content:flex-start">
        <button class="btn small" data-act="pw-toggle">비밀번호 변경</button>
        <button class="btn small" data-act="author-out">이 기기에서 작성자 확인 해제</button>
      </div>
      ${S.pwChange ? `<form class="form" data-kind="pw-change" style="margin-top:10px">
        <div class="row"><input class="in" type="password" data-f="pw" placeholder="새 비밀번호" autocomplete="new-password" aria-label="새 비밀번호"><input class="in" type="password" data-f="pw2" placeholder="새 비밀번호 확인" autocomplete="new-password" aria-label="새 비밀번호 확인"></div>
        <p class="hint">영문과 숫자를 섞어 6자 이상으로 정합니다.</p>
        <div class="actions"><button class="btn primary" type="submit">변경</button></div></form>` : ""}`;
  } else if (!prd.passwordSet) {
    authorBlock = `<details class="box"><summary><b>이 PRD를 쓰신 선생님이신가요?</b></summary>
      <p class="hint" style="margin:10px 0">비밀번호를 정하면 1번 자리의 작성자로 팀 만들기를 시작할 수 있습니다. 영문과 숫자를 섞어 6자 이상으로 정하고, 평소 쓰는 비밀번호는 쓰지 마세요. 잊으면 연수 운영진에게 초기화를 요청합니다.</p>
      <form class="form" data-kind="pw-setup"><div class="row">
        <input class="in" type="password" data-f="pw" placeholder="비밀번호" autocomplete="new-password" aria-label="비밀번호">
        <input class="in" type="password" data-f="pw2" placeholder="비밀번호 확인" autocomplete="new-password" aria-label="비밀번호 확인"></div>
        <div class="actions"><button class="btn primary" type="submit">비밀번호 설정</button></div></form></details>`;
  } else {
    authorBlock = `<details class="box author-entry" open><summary><b>이 PRD를 쓰신 ${esc(info.name)} 선생님이신가요?</b></summary>
      <div class="pw-guide">
        <p><b>처음 비밀번호는 연수 신청 때 적은 휴대전화 번호 뒷자리 4자리</b>입니다. 예: 010-1234-<b>5678</b> → <b>5678</b></p>
        <p>작성자 확인을 마치면 다른 사람이 알 수 없는 비밀번호로 바꿔 주세요.</p>
      </div>
      <form class="form" data-kind="pw-verify" style="margin-top:12px"><input class="in" type="password" data-f="pw" placeholder="휴대전화 뒷자리 4자리 또는 바꾼 비밀번호" autocomplete="current-password" autocapitalize="off" spellcheck="false" aria-label="작성자 비밀번호">
        <div class="actions"><span class="counter">확인이 안 되면 연수 운영진에게 초기화를 요청해 주세요.</span><button class="btn primary" type="submit">작성자 확인</button></div></form></details>`;
  }

  pane.innerHTML = `
    ${finalBlock(id, author)}
    <h3 class="sec-title">팀 만들기${t.teamName ? ` · ${esc(t.teamName)}` : ""}</h3>
    ${t.status === "ended" ? "" : `<ol class="steps" aria-label="팀 만들기 단계">${steps}</ol>`}
    <p class="hint">${statusText}</p>
    <div class="seats">${seatHTML.join("")}</div>
    ${applyBlock}${apps}${authorBlock}`;
  restoreDrafts(pane);
}

/* ---------------- 최종 결과물 제출 ----------------
   파일은 「최종 결과물 제출」 드라이브 폴더에 올리고, 작성자가 여기서 「제출 완료」를 표시한다(결과물 링크·메모는 선택). */
const finalOf = id => (S.prd[id] && S.prd[id].final) || null;
const finalDone = id => !!(finalOf(id) && finalOf(id).submitted);
const okUrl = u => !u || (/^https:\/\/[^\s]+$/.test(u) && u.length <= 500);
function finalBlock(id, author) {
  const f = finalOf(id), done = finalDone(id);
  const drive = `<a class="btn small" data-link="finalSubmit" href="${esc(currentLink("finalSubmit"))}" target="_blank" rel="noopener">최종 결과물 제출 폴더 열기</a>`;
  let body;
  if (done && !(author && S.finalEdit)) {
    body = `<p class="final-ok"><b>제출 완료</b> <span class="hint">${f.submittedAt ? timeAgo(f.submittedAt) : ""}</span></p>
      ${f.url ? `<p><a class="btn small primary" href="${esc(f.url)}" target="_blank" rel="noopener">결과물 열기</a></p>` : ""}
      ${f.note ? `<p class="hint">${esc(f.note)}</p>` : ""}
      ${author ? `<div class="actions" style="justify-content:flex-start"><button class="btn small" data-act="final-edit">고치기</button><button class="btn small danger" data-act="final-undo">제출 취소</button></div>` : ""}`;
  } else if (author) {
    body = `<p class="hint">파일은 아래 드라이브 폴더에 올리고, 다 올렸으면 「제출 완료」를 눌러 주세요. 결과물 주소(배포한 앱, 영상 등)가 있으면 함께 적습니다.</p>
      <form class="form" data-kind="final" style="margin-top:10px">
        <input class="in" data-f="url" data-draft="final-url" type="url" inputmode="url" maxlength="500" placeholder="결과물 주소 (선택, https://로 시작)" value="${esc((f && f.url) || "")}" aria-label="결과물 주소">
        <input class="in" data-f="note" data-draft="final-note" maxlength="300" placeholder="한마디 (선택, 300자 이내)" value="${esc((f && f.note) || "")}" aria-label="한마디">
        <div class="actions">${drive}${S.finalEdit ? '<button class="btn" type="button" data-act="final-cancel">취소</button>' : ""}<button class="btn primary" type="submit">제출 완료</button></div>
      </form>`;
  } else {
    body = `<p class="hint">아직 제출 전입니다. 작성자가 결과물을 올리면 여기에 표시됩니다.</p>`;
  }
  return `<div class="box final-box ${done ? "done" : ""}"><h4 style="margin:0 0 6px">최종 결과물</h4>${body}</div>`;
}
async function submitFinal(form) {
  const id = S.openId, url = $('[data-f="url"]', form).value.trim(), note = $('[data-f="note"]', form).value.trim().slice(0, 300);
  if (!okUrl(url)) { toast("결과물 주소는 https://로 시작해야 합니다."); return; }
  if (!confirm("최종 결과물을 제출 완료로 표시할까요?\n드라이브 폴더에 파일을 올렸는지 한 번 더 확인해 주세요.")) return;
  const ok = await authorWrite(() => F.updateDoc(P.prd(id), { final: { submitted: true, url, note, submittedAt: F.serverTimestamp() } }), "최종 결과물을 제출 완료로 표시했습니다.");
  if (!ok) return;
  ["final-url", "final-note"].forEach(k => delete S.draft[k]); S.finalEdit = false; renderTeam();
}

function authorLost() {
  S.author[S.openId] = false; rememberAuthor(S.openId, false);
  toast("작성자 확인이 풀렸습니다. 비밀번호를 다시 입력해 주세요.");
  renderTeam(); renderComments();
}
async function authorWrite(fn, ok) {
  if (S.busy) return false; S.busy = true;
  try { await fn(); if (ok) toast(ok); return true; }
  catch (e) { if (F.isDenied(e)) authorLost(); else toast("처리하지 못했습니다. 잠시 후 다시 시도해 주세요."); return false; }
  finally { S.busy = false; }
}
async function teamAct(act, el) {
  const id = S.openId, t = teamOf(id), ref = P.prd(id);
  switch (act) {
    case "final-edit": S.finalEdit = true; renderTeam(); return;
    case "final-cancel": S.finalEdit = false; renderTeam(); return;
    case "final-undo": {
      if (!confirm("제출 완료 표시를 취소할까요? 드라이브에 올린 파일은 지워지지 않습니다.")) return;
      const f = finalOf(id) || {};
      return authorWrite(() => F.updateDoc(ref, { final: { submitted: false, url: f.url || "", note: f.note || "", submittedAt: F.serverTimestamp() } }), "제출 완료 표시를 취소했습니다.");
    }
    case "apply-open": S.applyOpen = true; renderTeam(); return;
    case "apply-close": S.applyOpen = false; S.applyEdit = false; renderTeam(); return;
    case "apply-edit": S.applyEdit = true; renderTeam(); return;
    case "apply-cancel":
      if (!confirm("참여 신청을 취소할까요?")) return;
      try { await F.deleteDoc(P.app(id, S.uid)); toast("신청을 취소했습니다."); }
      catch { toast("취소하지 못했습니다. 모집이 닫혔을 수 있습니다."); }
      return;
    case "pw-toggle": S.pwChange = !S.pwChange; renderTeam(); return;
    case "author-out":
      try { await F.deleteDoc(P.key(id, S.uid)); } catch { /* 이미 없음 */ }
      S.author[id] = false; rememberAuthor(id, false); renderTeam(); renderComments(); toast("이 기기에서 작성자 확인을 해제했습니다."); return;
    case "activate": {
      const name = ($('[data-f="teamName"]') || {}).value?.trim() || "";
      return authorWrite(() => F.updateDoc(ref, { "team.status": "open", "team.teamName": name, "team.activatedAt": F.serverTimestamp() }), "팀 모집을 열었습니다.");
    }
    case "pick": {
      const uid = el.dataset.uid, sel = t.members.some(m => m.uid === uid);
      const a = S.apps.find(x => x.id === uid) || t.members.find(m => m.uid === uid); if (!a) return;
      if (!sel && t.members.length >= t.capacity - 1) { toast(`작성자 포함 ${t.capacity}명이 모두 찼습니다. 다른 분을 고르려면 먼저 선정을 취소해 주세요.`); return; }
      const members = sel ? t.members.filter(m => m.uid !== uid) : [...t.members, { uid, org: a.org, name: a.name }];
      return authorWrite(() => F.updateDoc(ref, { "team.members": members }), sel ? `${a.name} 선생님 선정을 취소했습니다.` : `${a.name} 선생님을 ${members.length + 1}번 자리로 선정했습니다.`);
    }
    case "finalize": {
      const left = t.capacity - 1 - t.members.length;
      if (left > 0) { toast(`팀원 ${t.capacity - 1}명을 모두 고른 뒤 확정할 수 있습니다. ${left}명이 남았습니다.`); return; }
      if (!confirm(`작성자 포함 ${t.capacity}명으로 팀을 확정할까요? 확정하면 새 신청을 받지 않습니다.`)) return;
      return authorWrite(() => F.updateDoc(ref, { "team.status": "finalized", "team.finalizedAt": F.serverTimestamp() }), "팀을 확정했습니다.");
    }
    case "close": return authorWrite(() => F.updateDoc(ref, { "team.status": "closed" }), "모집을 닫았습니다.");
    case "end":
      if (!confirm("팀 모집을 마감할까요?\n다른 선생님은 더 이상 신청할 수 없습니다. 이미 받은 신청은 남아 있고, 나중에 「다시 모집하기」로 열 수 있습니다.")) return;
      return authorWrite(() => F.updateDoc(ref, { "team.status": "ended" }), "팀 모집을 마감했습니다.");
    case "reopen": return authorWrite(() => F.updateDoc(ref, { "team.status": "open" }), "모집을 다시 열었습니다.");
  }
}
async function submitApply(form) {
  const id = S.openId, ident = readIdent(form); if (!ident) return;
  const note = $('[data-f="note"]', form).value.trim().slice(0, 100);
  try {
    await F.setDoc(P.app(id, S.uid), { ...ident, note, at: F.serverTimestamp() });
    ["apply-org", "apply-name", "apply-note"].forEach(k => delete S.draft[k]);
    S.applyOpen = false; S.applyEdit = false; renderTeam(); toast("팀 참여를 신청했습니다.");
  } catch { toast("신청하지 못했습니다. 모집이 닫혔는지 확인해 주세요."); }
}
async function submitPw(kindName, form) {
  const id = S.openId, pw = $('[data-f="pw"]', form).value, pw2f = $('[data-f="pw2"]', form);
  if (kindName !== "pw-verify") {
    if (!goodPassword(pw)) { toast("영문과 숫자를 섞어 6~30자로 정해 주세요."); return; }
    if (pw2f && pw !== pw2f.value) { toast("두 비밀번호가 서로 다릅니다."); return; }
  }
  if (S.busy) return; S.busy = true;
  try {
    if (kindName === "pw-setup") {
      const b = F.writeBatch(F.db);
      b.set(P.secret(id), { password: pw, setBy: S.uid, setAt: F.serverTimestamp(), resetByAdmin: false });
      b.set(P.key(id, S.uid), { password: pw, at: F.serverTimestamp() });
      b.update(P.prd(id), { passwordSet: true });
      await b.commit();
      S.author[id] = true; rememberAuthor(id, true); toast("비밀번호를 설정했습니다. 이제 팀 만들기를 활성화할 수 있습니다.");
    } else if (kindName === "pw-verify") {
      await F.setDoc(P.key(id, S.uid), { password: pw, at: F.serverTimestamp() });
      S.author[id] = true; rememberAuthor(id, true); S.usedDefault[id] = /^[0-9]{4}$/.test(pw); markAppsSeen();
      toast(S.usedDefault[id] ? "작성자로 확인되었습니다. 비밀번호를 바꿔 주세요." : "작성자로 확인되었습니다.");
    } else {
      const b = F.writeBatch(F.db);
      b.update(P.secret(id), { password: pw, setBy: S.uid, setAt: F.serverTimestamp(), resetByAdmin: false });
      b.set(P.key(id, S.uid), { password: pw, at: F.serverTimestamp() });
      await b.commit();
      S.pwChange = false; S.usedDefault[id] = false; toast("비밀번호를 바꿨습니다.");
    }
    renderTeam(); renderComments();
  } catch (e) {
    if (!F.isDenied(e)) toast("서버에 연결하지 못했습니다. 인터넷 연결을 확인한 뒤 다시 시도해 주세요.");
    else if (kindName === "pw-verify") toast("비밀번호가 맞지 않습니다.");
    else if (kindName === "pw-setup") toast("이미 비밀번호가 설정되어 있습니다. 작성자 확인으로 들어가 주세요.");
    else if (F.isDenied(e)) authorLost();
    else toast("처리하지 못했습니다.");
  } finally { S.busy = false; }
}

/* ---------------- 입력 보존 ---------------- */
function updateCounter(form) {
  const c = $("[data-counter]", form), b = $('[data-f="body"]', form);
  if (c && b) c.textContent = `${b.value.length}/500`;
}
function restoreDrafts(root) {
  $$("[data-draft]", root).forEach(el => { if (S.draft[el.dataset.draft] != null) el.value = S.draft[el.dataset.draft]; });
  $$("form", root).forEach(updateCounter);
}

/* ---------------- 이벤트 ---------------- */
function bind() {
  document.addEventListener("click", e => {
    const tr = e.target.closest("[data-track]"); if (tr) { setTrack(tr.dataset.track); return; }
    const like = e.target.closest("[data-like]"); if (like) { toggleLike(like.dataset.like); return; }
    const op = e.target.closest("[data-open]"); if (op) { openDoc(op.dataset.open, op.dataset.tab); return; }
    const act = e.target.closest("[data-act]");
    if (act && S.openId) {
      const a = act.dataset.act;
      if (["reply", "cancel-reply", "edit", "cancel-edit", "del", "hide", "unhide"].includes(a)) commentAct(a, act);
      else teamAct(a, act);
    }
  });
  $("#paper").addEventListener("submit", e => {
    e.preventDefault();
    const f = e.target, k = f.dataset.kind;
    if (k === "new") addComment(f, null);
    else if (k === "reply") addComment(f, { root: f.dataset.root, to: S.replyFor && S.replyFor.root === f.dataset.root ? S.replyFor.to : null });
    else if (k === "edit") saveEdit(f);
    else if (k === "apply") submitApply(f);
    else if (k === "final") submitFinal(f);
    else if (k && k.startsWith("pw-")) submitPw(k, f);
  });
  $("#paper").addEventListener("input", e => {
    const el = e.target;
    if (el.dataset.draft) S.draft[el.dataset.draft] = el.value;
    const f = el.closest("form"); if (f) updateCounter(f);
  });
  $$("#tabs button").forEach(b => b.addEventListener("click", () => setTab(b.dataset.tab)));
  $("#vclose").addEventListener("click", closeDoc);
  $("#scrim").addEventListener("click", closeDoc);
  document.addEventListener("keydown", e => {
    if (e.key !== "Escape") return;
    if ($("#reqDlg").classList.contains("on")) closeReq(); else if (S.openId) closeDoc();
  });
  $("#vprint").addEventListener("click", () => {
    setTab("doc"); document.body.classList.add("printing"); window.print(); document.body.classList.remove("printing");
  });
  const fb = $$("#filter button");
  fb.forEach((b, i) => b.addEventListener("click", () => {
    S.filter = b.dataset.f; fb.forEach(x => x.setAttribute("aria-pressed", x === b));
    $("#filter .thumb").style.transform = `translateX(${i * 100}%)`; renderCards();
  }));
  $("#q").addEventListener("input", e => { S.q = e.target.value.trim().toLowerCase(); renderCards(); });
  $("#sort").addEventListener("change", e => { S.sort = e.target.value; store.set("prd.sort", S.sort); renderCards(); });
  $("#vcopy").addEventListener("click", () => copyLink(S.openId));
  bindRequests();
  $$(".seg").forEach(s => { s.querySelector(".thumb").style.width = `calc((100% - 6px) / ${s.querySelectorAll("button").length})`; });
}

/* ---------------- PRD 링크 복사 ---------------- */
async function copyLink(id) {
  if (!id) return;
  const url = `${location.origin}${location.pathname}#${id}`;
  try { await navigator.clipboard.writeText(url); toast("이 PRD 링크를 복사했습니다. 메신저에 붙여 넣어 공유하세요."); }
  catch { window.prompt("아래 주소를 복사해 주세요.", url); }
}

/* ---------------- 공지·일정 띠 (config/notice, 관리자 화면에서 편집) ---------------- */
async function loadNotice() {
  try {
    const n = await F.getDoc(P.notice());
    const items = n.exists() && Array.isArray(n.data().items) ? n.data().items.filter(x => x && x.text) : [];
    $("#noticeList").innerHTML = items.map(x => {
      const txt = esc(x.text), when = x.when ? `<b>${esc(x.when)}</b>` : "";
      const body = x.url && /^https:\/\/[^\s]+$/.test(x.url) ? `<a href="${esc(x.url)}" target="_blank" rel="noopener">${txt}</a>` : txt;
      return `<li>${when}<span>${body}</span></li>`;
    }).join("");
    $("#noticeBar").hidden = !items.length;
  } catch { /* 공지 없음 */ }
}

/* ---------------- 작성자에게 새 신청 표시 ---------------- */
async function loadNewApps() {
  const ids = authorOf().filter(id => byId[id]);
  await Promise.all(ids.map(async id => {
    try {
      const seen = store.get(seenKey(id), 0);
      const snap = await F.getDocs(P.apps(id));
      S.newApps[id] = snap.docs.filter(d => tsMs(d.data().at) > seen).length;
    } catch { /* 무시 */ }
  }));
  renderCards();
}

/* ---------------- 운영진에게 요청하기 (requests 컬렉션) ---------------- */
const REQ_KINDS = { pw: "작성자 비밀번호 초기화", team: "팀·신청 문의", prd: "PRD 수정·추가 요청", bug: "사이트 오류 신고", etc: "기타" };
const REQ_STATUS = { new: "접수", doing: "처리 중", done: "완료" };
function openReq(kindKey) {
  if (!enabled || !S.uid) { toast("서버에 연결된 뒤에 요청할 수 있습니다. 잠시 후 다시 시도해 주세요."); return; }
  S.req = { kind: REQ_KINDS[kindKey] ? kindKey : (S.req.kind || "etc"), prdId: S.openId || S.req.prdId || "" };
  renderReq(); $("#reqDlg").classList.add("on"); $("#reqDlg").setAttribute("aria-hidden", "false");
  document.body.style.overflow = "hidden"; loadMyReqs();
}
function closeReq() {
  $("#reqDlg").classList.remove("on"); $("#reqDlg").setAttribute("aria-hidden", "true");
  if (!S.openId) document.body.style.overflow = "";
}
function renderReq() {
  const m = me(), d = S.draft;
  $("#reqPane").innerHTML = `
    <form class="form" data-kind="req" id="reqForm">
      <div class="row">
        <label><span class="hint">요청 종류</span><select class="in" data-f="kind">${Object.entries(REQ_KINDS).map(([k, v]) => `<option value="${k}" ${k === S.req.kind ? "selected" : ""}>${v}</option>`).join("")}</select></label>
        <label><span class="hint">관련 PRD (선택)</span><select class="in" data-f="prdId"><option value="">선택 안 함</option>${PRDS.map(p => `<option value="${p.id}" ${p.id === S.req.prdId ? "selected" : ""}>${esc(p.org)} ${esc(p.name)} · ${esc(p.title)}</option>`).join("")}</select></label>
      </div>
      <div class="row">
        <input class="in" data-f="org" data-draft="req-org" maxlength="30" placeholder="소속 (예: 동산초)" value="${esc(d["req-org"] ?? m.org)}" aria-label="소속">
        <input class="in" data-f="name" data-draft="req-name" maxlength="20" placeholder="이름" value="${esc(d["req-name"] ?? m.name)}" aria-label="이름">
      </div>
      <input class="in" data-f="email" data-draft="req-email" type="email" maxlength="100" placeholder="답장 받을 이메일 (선택)" value="${esc(d["req-email"] ?? store.get("prd.email", ""))}" aria-label="답장 받을 이메일">
      <textarea class="in" data-f="body" data-draft="req-body" maxlength="1000" placeholder="요청 내용을 적어 주세요. 학생 개인정보와 비밀번호는 적지 않습니다." aria-label="요청 내용">${esc(d["req-body"] || "")}</textarea>
      <div class="actions"><span class="counter" data-counter>0/1000</span><button class="btn" type="button" data-req="close">닫기</button><button class="btn primary" type="submit">보내기</button></div>
    </form>
    <h4 style="margin:24px 0 8px">내가 보낸 요청</h4>
    <div id="myReqs"><p class="hint">불러오는 중입니다.</p></div>`;
  const b = $('[data-f="body"]', $("#reqForm")), c = $("[data-counter]", $("#reqForm"));
  c.textContent = `${b.value.length}/1000`;
}
async function loadMyReqs() {
  try {
    const snap = await F.getDocs(F.query(P.requests(), F.where("uid", "==", S.uid)));
    const list = snap.docs.map(d => ({ id: d.id, ...d.data() })).sort((a, b) => tsMs(b.createdAt) - tsMs(a.createdAt));
    $("#myReqs").innerHTML = list.length ? list.map(r => `<div class="box req-item">
        <div class="who"><b>${esc(REQ_KINDS[r.kind] || r.kind)}</b> <span class="req-st ${r.status}">${REQ_STATUS[r.status] || r.status}</span> <span class="hint">${timeAgo(r.createdAt)}</span></div>
        <p class="body">${esc(r.body)}</p>
        ${r.adminReply ? `<div class="pw-guide"><b>운영진 답변</b><p>${esc(r.adminReply)}</p></div>` : ""}</div>`).join("")
      : '<p class="hint">이 기기에서 보낸 요청이 없습니다.</p>';
  } catch { $("#myReqs").innerHTML = '<p class="hint">보낸 요청을 불러오지 못했습니다.</p>'; }
}
async function submitReq(form) {
  const v = k => $(`[data-f="${k}"]`, form).value.trim();
  const ident = readIdent(form); if (!ident) return;
  const kindKey = v("kind"), prdId = v("prdId"), email = v("email"), body = v("body");
  if (!len(body, 1, 1000)) { toast("요청 내용을 1~1000자로 적어 주세요."); return; }
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { toast("이메일 주소를 확인해 주세요."); return; }
  if (S.busy) return; S.busy = true;
  try {
    await F.addDoc(P.requests(), { kind: REQ_KINDS[kindKey] ? kindKey : "etc", prdId: byId[prdId] ? prdId : "", org: ident.org, name: ident.name,
      email, body, uid: S.uid, status: "new", createdAt: F.serverTimestamp() });
    store.set("prd.email", email);
    ["req-body"].forEach(k => delete S.draft[k]);
    toast("요청을 보냈습니다. 운영진이 확인하면 이 창의 「내가 보낸 요청」에서 답변을 볼 수 있습니다.");
    S.req.kind = kindKey; renderReq(); loadMyReqs();
  } catch { toast("요청을 보내지 못했습니다. 잠시 후 다시 시도해 주세요."); }
  finally { S.busy = false; }
}
function bindRequests() {
  document.addEventListener("click", e => {
    const b = e.target.closest("[data-req]"); if (!b) return;
    e.preventDefault();
    if (b.dataset.req === "open") openReq(b.dataset.reqKind);
    if (b.dataset.req === "close") closeReq();
  });
  $("#reqDlg").addEventListener("submit", e => { e.preventDefault(); if (e.target.dataset.kind === "req") submitReq(e.target); });
  $("#reqDlg").addEventListener("input", e => {
    const el = e.target; if (el.dataset.draft) S.draft[el.dataset.draft] = el.value;
    if (el.dataset.f === "body") { const c = $("[data-counter]", $("#reqForm")); if (c) c.textContent = `${el.value.length}/1000`; }
  });
}

/* ---------------- 시작 ---------------- */
/* ---------------- NEW 딱지: 서버 시간 기준 1일 ----------------
   추가 시각 = Firestore prds 문서의 createdAt(관리자가 초기 데이터를 만들 때 서버 시각), 없으면 data.py의 added.
   지금 시각 = 이 사이트를 내려 준 서버(GitHub Pages) 응답의 Date 헤더. 브라우저 시계가 틀려도 영향을 받지 않음. */
const NEW_MS = 24 * 60 * 60 * 1000;
function serverNow() { return Date.now() + (S.clockSkew || 0); }
function addedAt(d) {
  const c = S.prd[d.id] && S.prd[d.id].createdAt;
  if (c && c.toMillis) return c.toMillis();
  return d.added ? Date.parse(d.added) : NaN;
}
function isNew(d) { const a = addedAt(d); return !isNaN(a) && serverNow() - a >= -5 * 60 * 1000 && serverNow() - a < NEW_MS; }
async function syncClock() {
  try {
    const r = await fetch(location.pathname + "?t=" + Date.now(), { method: "HEAD", cache: "no-store" });
    const h = r.headers.get("date"); if (h) { S.clockSkew = Date.parse(h) - Date.now(); renderCards(); }
  } catch { /* 서버 시각을 못 얻으면 브라우저 시각 사용 */ }
}

/* ---------------- 제출 링크: 관리자 화면에서 정한 주소(config/site)를 우선 사용 ---------------- */
const LINKS = Object.assign({}, window.LINKS || {});
const currentLink = k => LINKS[k] || "#";
function applyLinks(L) {
  if (L) Object.entries(L).forEach(([k, u]) => { if (typeof u === "string" && /^https:\/\/[^\s]+$/.test(u)) LINKS[k] = u; });
  $$("[data-link]").forEach(a => { if (LINKS[a.dataset.link]) a.href = LINKS[a.dataset.link]; });
}
async function loadLinks() {
  try { const c = await F.getDoc(P.config()); if (c.exists()) applyLinks(c.data().links); } catch { /* links.js 값 유지 */ }
}

async function start() {
  S.track = store.get("prd.track", "all"); if (S.track !== "all" && !TRACKS[S.track]) S.track = "all";
  S.sort = store.get("prd.sort", "base"); $("#sort").value = S.sort; if ($("#sort").value !== S.sort) S.sort = "base";
  bind(); renderTracks(); renderCards(); syncClock();
  const hash = location.hash.slice(1);
  if (byId[hash]) openDoc(hash);
  if (!enabled) { $("#offline").hidden = false; return; }
  try {
    const u = await F.anonUser(); S.uid = u.uid;
  } catch {
    $("#offline").textContent = "서버에 연결하지 못했습니다. 원문은 볼 수 있고, 좋아요·덧글은 잠시 후 새로고침하면 쓸 수 있습니다.";
    $("#offline").hidden = false; return;
  }
  F.onSnapshot(F.collection(F.db, "prds"), snap => {
    const before = S.openId ? JSON.stringify(S.prd[S.openId] || null) : "";
    const next = {}; snap.docs.forEach(d => { next[d.id] = d.data(); }); S.prd = next;
    renderCards();
    if (S.openId && JSON.stringify(S.prd[S.openId] || null) !== before) {
      // 비밀번호를 입력하는 중이면 지우지 않도록 다시 그리기를 미룬다
      const typing = document.activeElement && document.activeElement.type === "password" && $("#pane-team").contains(document.activeElement);
      if (!typing) renderTeam();
      paintTeamTab();
    }
  }, () => {});
  loadCounts(); loadLinks(); loadNotice(); loadNewApps();
  if (S.openId) openDoc(S.openId, S.tab);
}
start();
