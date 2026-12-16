// =====================================================================
// MAHALLU 360 — SEPARATE CHAT MODULE (chat-module.js)
// Real-time community chat powered by Firebase Firestore
// =====================================================================

import {
  collection,
  addDoc,
  deleteDoc,
  doc,
  query,
  orderBy,
  limit,
  onSnapshot,
  serverTimestamp
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";

const DEFAULT_CHAT_CONFIG = {
  collectionName: "messages",
  maxMessages: 100
};

function escapeChatHtml(str = "") {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function formatChatTime(ts) {
  if (!ts) return "Just now";
  const dateObj = typeof ts.toDate === "function" ? ts.toDate() : new Date(ts);
  if (Number.isNaN(dateObj.getTime())) return "Just now";
  return dateObj.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

export function createMahalluChatModule(options = {}) {
  const {
    db,
    getState,
    onToast = () => {},
    collectionName = DEFAULT_CHAT_CONFIG.collectionName,
    maxMessages = DEFAULT_CHAT_CONFIG.maxMessages
  } = options;

  if (!db) {
    throw new Error("MahalluChatModule requires a Firestore `db` instance.");
  }

  let unsubscribe = null;
  let containerEl = null;

  function renderChatLayout(targetEl) {
    containerEl = targetEl;
    const appState = typeof getState === "function" ? getState() : {};
    const profile = appState.userProfile || null;
    const isAdmin = Boolean(appState.isAdmin);

    const senderDisplay = isAdmin
      ? "Admin (MAHALLU 360)"
      : profile
      ? `${profile.fullName} · ${profile.unit}`
      : "Guest Visitor";

    containerEl.innerHTML = `
      <div class="card" style="padding:0; overflow:hidden;">
        <div style="background:linear-gradient(135deg, var(--emerald-950), var(--emerald-800)); color:#fff; padding:16px 20px; display:flex; justify-content:space-between; align-items:center; gap:10px; border-bottom:2px solid rgba(245,158,11,0.45);">
          <div>
            <div style="font-size:1.05rem; font-weight:800;">Mahallu Community Chat</div>
            <div style="font-size:0.76rem; color:var(--gold-200);">Posting as: <strong>${escapeChatHtml(senderDisplay)}</strong></div>
          </div>
          <span class="badge-time">Live</span>
        </div>

        <div id="mahallu-chat-feed" style="max-height:420px; overflow-y:auto; padding:16px; display:flex; flex-direction:column; gap:10px; background:var(--ivory-bg);">
          <div style="text-align:center; color:var(--text-muted); font-size:0.86rem;">Loading messages...</div>
        </div>

        <form id="mahallu-chat-form" style="padding:14px 16px; background:#fff; border-top:1px solid var(--border-soft); display:grid; gap:10px;">
          ${
            !profile && !isAdmin
              ? `
              <div style="display:grid; grid-template-columns:1fr 1fr; gap:10px;">
                <input type="text" id="chat-guest-name" class="form-control" placeholder="Your Name *" required />
                <input type="text" id="chat-guest-unit" class="form-control" placeholder="Unit (e.g. Chilavil)" />
              </div>
            `
              : ""
          }
          <div style="display:flex; gap:10px; align-items:center;">
            <input
              type="text"
              id="chat-message-input"
              class="form-control ml-text"
              placeholder="Write a message to the community..."
              maxlength="600"
              required
            />
            <button type="submit" id="chat-send-btn" class="btn btn-emerald" style="flex-shrink:0;">Send</button>
          </div>
        </form>
      </div>
    `;

    const form = containerEl.querySelector("#mahallu-chat-form");
    form.addEventListener("submit", handleSendMessage);

    startListening();
  }

  function renderMessagesList(messages) {
    const feedEl = containerEl?.querySelector("#mahallu-chat-feed");
    if (!feedEl) return;

    const appState = typeof getState === "function" ? getState() : {};
    const isAdmin = Boolean(appState.isAdmin);
    const currentMobile = appState.userProfile?.mobile || "";

    if (!messages.length) {
      feedEl.innerHTML = `
        <div style="text-align:center; color:var(--text-muted); font-size:0.88rem; padding:24px 12px;">
          No messages yet. Start the conversation for Chilavil Mahallu Sammelanam!
        </div>
      `;
      return;
    }

    feedEl.innerHTML = messages
      .map((msg) => {
        const isOwn = currentMobile && msg.mobile === currentMobile;
        const badgeText = msg.isAdmin
          ? "ADMIN"
          : [msg.unit, msg.designation].filter(Boolean).join(" · ");

        return `
          <div style="align-self:${isOwn ? "flex-end" : "flex-start"}; max-width:85%; background:${isOwn ? "var(--emerald-50)" : "#fff"}; border:1px solid ${isOwn ? "var(--emerald-100)" : "var(--border-soft)"}; border-radius:14px; padding:10px 14px; box-shadow:var(--shadow-sm);">
            <div style="display:flex; align-items:center; justify-content:space-between; gap:10px; margin-bottom:4px;">
              <div style="font-size:0.78rem; font-weight:800; color:var(--emerald-950);">
                ${escapeChatHtml(msg.senderName || "Member")}
                ${badgeText ? `<span style="margin-left:6px; background:var(--gold-100); color:var(--gold-600); padding:1px 7px; border-radius:999px; font-size:0.68rem;">${escapeChatHtml(badgeText)}</span>` : ""}
              </div>
              <span style="font-size:0.68rem; color:var(--text-muted);">${escapeChatHtml(formatChatTime(msg.createdAt))}</span>
            </div>
            <div class="ml-text" style="font-size:0.9rem; color:var(--text-main); word-break:break-word;">${escapeChatHtml(msg.text)}</div>
            ${
              isAdmin
                ? `<div style="margin-top:6px; text-align:right;"><button type="button" class="btn btn-danger btn-sm" data-delete-chat-id="${escapeChatHtml(msg.id)}">Delete</button></div>`
                : ""
            }
          </div>
        `;
      })
      .join("");

    feedEl.querySelectorAll("[data-delete-chat-id]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const id = btn.getAttribute("data-delete-chat-id");
        try {
          await deleteDoc(doc(db, collectionName, id));
          onToast("Message deleted.");
        } catch (err) {
          onToast("Failed to delete message: " + err.message);
        }
      });
    });

    feedEl.scrollTop = feedEl.scrollHeight;
  }

  function startListening() {
    if (unsubscribe) {
      unsubscribe();
      unsubscribe = null;
    }

    const q = query(
      collection(db, collectionName),
      orderBy("createdAt", "asc"),
      limit(maxMessages)
    );

    unsubscribe = onSnapshot(
      q,
      (snap) => {
        const list = [];
        snap.forEach((d) => list.push({ id: d.id, ...d.data() }));
        renderMessagesList(list);
      },
      (err) => {
        console.warn("Chat listener error:", err.message);
        const feedEl = containerEl?.querySelector("#mahallu-chat-feed");
        if (feedEl) {
          feedEl.innerHTML = `<div style="text-align:center; color:var(--text-muted); font-size:0.84rem;">Unable to sync chat right now.</div>`;
        }
      }
    );
  }

  async function handleSendMessage(e) {
    e.preventDefault();
    const inputEl = containerEl.querySelector("#chat-message-input");
    const sendBtn = containerEl.querySelector("#chat-send-btn");
    const text = inputEl.value.trim();
    if (!text) return;

    const appState = typeof getState === "function" ? getState() : {};
    const profile = appState.userProfile || null;
    const isAdmin = Boolean(appState.isAdmin);

    let senderName = "Guest Visitor";
    let unit = "";
    let designation = "";
    let mobile = "";

    if (isAdmin) {
      senderName = "Admin";
      designation = "Admin";
    } else if (profile) {
      senderName = profile.fullName || "Member";
      unit = profile.unit || "";
      designation = profile.designation || "";
      mobile = profile.mobile || "";
    } else {
      const guestName = containerEl.querySelector("#chat-guest-name")?.value.trim() || "";
      const guestUnit = containerEl.querySelector("#chat-guest-unit")?.value.trim() || "";
      if (!guestName) {
        onToast("Please enter your name to send a message.");
        return;
      }
      senderName = guestName;
      unit = guestUnit;
    }

    sendBtn.disabled = true;
    try {
      await addDoc(collection(db, collectionName), {
        text,
        senderName,
        unit,
        designation,
        mobile,
        isAdmin,
        createdAt: serverTimestamp()
      });
      inputEl.value = "";
    } catch (err) {
      console.error("Send chat error:", err);
      onToast("Could not send message: " + err.message);
    } finally {
      sendBtn.disabled = false;
      inputEl.focus();
    }
  }

  return {
    mount(targetEl) {
      if (!targetEl) return;
      renderChatLayout(targetEl);
    },
    refresh() {
      if (containerEl) renderChatLayout(containerEl);
    },
    destroy() {
      if (unsubscribe) {
        unsubscribe();
        unsubscribe = null;
      }
    }
  };
}