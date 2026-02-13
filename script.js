/* ══════════════════════════════════════════════
   CHATFLOW — Frontend Script
   Vanilla JS + Socket.io client
   ══════════════════════════════════════════════ */

(function () {
  'use strict';

  /* ─── DOM References ─── */
  const joinOverlay      = document.getElementById('join-overlay');
  const joinBtn          = document.getElementById('join-btn');
  const usernameInput    = document.getElementById('username-input');
  const app              = document.getElementById('app');
  const myAvatar         = document.getElementById('my-avatar');
  const myUsernameEl     = document.getElementById('my-username');
  const usersList        = document.getElementById('users-list');
  const messagesArea     = document.getElementById('messages-area');
  const messagesContainer= document.getElementById('messages-container');
  const typingIndicator  = document.getElementById('typing-indicator');
  const typingText       = document.getElementById('typing-text');
  const msgInput         = document.getElementById('msg-input');
  const sendBtn          = document.getElementById('send-btn');
  const onlineCount      = document.getElementById('online-count');
  const onlineCountHeader= document.getElementById('online-count-header');
  const lastMsgPreview   = document.getElementById('last-message-preview');
  const lastMsgTime      = document.getElementById('last-message-time');
  const unreadBadge      = document.getElementById('unread-badge');
  const searchToggleBtn  = document.getElementById('search-toggle-btn');
  const searchBar        = document.getElementById('search-bar');
  const searchInput      = document.getElementById('search-input');
  const backBtn          = document.getElementById('back-btn');
  const toastEl          = document.getElementById('toast');
  const globalRoomItem   = document.getElementById('global-room-item');

  /* ─── State ─── */
  let socket        = null;
  let myId          = null;
  let myUsername    = '';
  let myColor       = '';
  let typingTimer   = null;
  let isTyping      = false;
  let typingUsers   = new Map(); // id -> { username, timer }
  let unreadCount   = 0;
  let isChatVisible = true;
  let lastMsgDate   = null;

  /* ─── Utilities ─── */

  function initials(name) {
    return name.split(' ').map(p => p[0]).join('').slice(0, 2).toUpperCase();
  }

  function formatTime(iso) {
    const d = new Date(iso);
    return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }

  function formatDate(iso) {
    const d   = new Date(iso);
    const now = new Date();
    const today = now.toDateString();
    const yesterday = new Date(now - 86400000).toDateString();
    if (d.toDateString() === today)     return 'Today';
    if (d.toDateString() === yesterday) return 'Yesterday';
    return d.toLocaleDateString([], { weekday:'long', month:'long', day:'numeric' });
  }

  function sameDay(a, b) {
    if (!a) return false;
    return new Date(a).toDateString() === new Date(b).toDateString();
  }

  function showToast(msg, duration = 3000) {
    toastEl.textContent = msg;
    toastEl.classList.add('show');
    clearTimeout(showToast._t);
    showToast._t = setTimeout(() => toastEl.classList.remove('show'), duration);
  }

  function autoResize(el) {
    el.style.height = 'auto';
    el.style.height = Math.min(el.scrollHeight, 140) + 'px';
  }

  function scrollToBottom(smooth = true) {
    messagesArea.scrollTo({
      top: messagesArea.scrollHeight,
      behavior: smooth ? 'smooth' : 'instant',
    });
  }

  function isNearBottom() {
    const threshold = 120;
    return messagesArea.scrollHeight - messagesArea.scrollTop - messagesArea.clientHeight < threshold;
  }

  /* ─── Avatar color ─── */
  function avatarStyle(color) {
    return `background:${color};`;
  }

  /* ─── Build message elements ─── */

  function createDateSep(iso) {
    const el = document.createElement('div');
    el.className = 'date-sep';
    el.innerHTML = `<span>${formatDate(iso)}</span>`;
    return el;
  }

  function createSystemMsg(msg) {
    const el = document.createElement('div');
    el.className = 'msg-system';
    el.dataset.msgId = msg.id;
    el.innerHTML = `<span>${escapeHtml(msg.text)}</span>`;
    return el;
  }

  let lastSenderId = null;

  function createChatMsg(msg) {
    const isOut      = msg.from === myId;
    const isConsec   = msg.from === lastSenderId;
    lastSenderId = msg.from;

    const wrapper = document.createElement('div');
    wrapper.className = `msg-wrapper ${isOut ? 'out' : 'in'}${isConsec ? ' consecutive' : ''}`;
    wrapper.dataset.msgId = msg.id;

    const color = isOut ? myColor : (msg.color || '#8696a0');

    const ticks = isOut ? '<span class="msg-ticks">✓✓</span>' : '';

    wrapper.innerHTML = `
      <div class="msg-avatar" style="${avatarStyle(color)}">${initials(msg.username)}</div>
      <div class="bubble">
        <span class="sender-name" style="color:${color}">${escapeHtml(msg.username)}</span>
        <div class="msg-text">${formatMsgText(msg.text)}</div>
        <div class="msg-meta">
          <span class="msg-time">${formatTime(msg.timestamp)}</span>
          ${ticks}
        </div>
      </div>
    `;
    return wrapper;
  }

  /* ─── Render single message into container ─── */
  function appendMessage(msg, noScroll = false) {
    const wasNearBottom = isNearBottom();

    // Date separator
    if (!sameDay(lastMsgDate, msg.timestamp)) {
      if (msg.type !== 'system') {
        messagesContainer.appendChild(createDateSep(msg.timestamp));
      }
      lastMsgDate = msg.timestamp;
    }

    let el;
    if (msg.type === 'system') {
      el = createSystemMsg(msg);
    } else {
      el = createChatMsg(msg);
      // Update sidebar preview
      lastMsgPreview.textContent = (msg.from === myId ? 'You: ' : msg.username + ': ') + truncate(msg.text, 35);
      lastMsgTime.textContent    = formatTime(msg.timestamp);

      // Unread badge when tab not focused
      if (!document.hasFocus() || !isChatVisible) {
        unreadCount++;
        unreadBadge.textContent = unreadCount > 99 ? '99+' : unreadCount;
        unreadBadge.classList.remove('hidden');
        document.title = `(${unreadCount}) ChatFlow`;
      }
    }

    messagesContainer.appendChild(el);

    if (!noScroll && (wasNearBottom || msg.from === myId)) {
      scrollToBottom();
    }
  }

  /* ─── Render full history ─── */
  function renderHistory(msgs) {
    messagesContainer.innerHTML = '';
    lastMsgDate   = null;
    lastSenderId  = null;
    msgs.forEach(m => appendMessage(m, true));
    scrollToBottom(false);
  }

  /* ─── Users list ─── */
  function renderUsers(users) {
    const count = users.length;
    onlineCount.textContent       = count;
    onlineCountHeader.textContent = `${count} online`;
    usersList.innerHTML = '';

    users.forEach(u => {
      const isMe = u.id === myId;
      const li   = document.createElement('div');
      li.className  = 'user-item';
      li.dataset.uid = u.id;
      li.innerHTML = `
        <div class="user-item-avatar" style="${avatarStyle(u.color)}">${initials(u.username)}</div>
        <span class="user-item-name">${escapeHtml(u.username)}</span>
        ${isMe ? '<span class="user-item-you">You</span>' : '<div class="online-status-dot"></div>'}
      `;
      usersList.appendChild(li);
    });
  }

  /* ─── Typing indicator ─── */
  function updateTypingUI() {
    const typers = Array.from(typingUsers.values()).map(u => u.username);
    if (typers.length === 0) {
      typingIndicator.classList.add('hidden');
      return;
    }
    typingIndicator.classList.remove('hidden');
    if (typers.length === 1) {
      typingText.textContent = `${typers[0]} is typing`;
    } else if (typers.length === 2) {
      typingText.textContent = `${typers[0]} and ${typers[1]} are typing`;
    } else {
      typingText.textContent = `${typers.length} people are typing`;
    }
    // Scroll so typing indicator is visible
    scrollToBottom();
  }

  /* ─── Send message ─── */
  function sendMessage() {
    const text = msgInput.value.trim();
    if (!text || !socket) return;

    socket.emit('message', { text });
    msgInput.value = '';
    autoResize(msgInput);
    sendBtn.disabled = true;
    stopTyping();
  }

  /* ─── Typing signals ─── */
  function startTyping() {
    if (!isTyping) {
      isTyping = true;
      socket?.emit('typing', { isTyping: true });
    }
    clearTimeout(typingTimer);
    typingTimer = setTimeout(stopTyping, 2500);
  }

  function stopTyping() {
    if (isTyping) {
      isTyping = false;
      socket?.emit('typing', { isTyping: false });
    }
    clearTimeout(typingTimer);
  }

  /* ─── Join ─── */
  function join() {
    const username = usernameInput.value.trim();
    if (!username) { usernameInput.focus(); return; }

    joinBtn.disabled = true;
    joinBtn.querySelector('span').textContent = 'Connecting…';

    // Connect socket
    socket = io({ transports: ['websocket', 'polling'] });

    socket.on('connect', () => {
      socket.emit('join', { username });
    });

    socket.on('connect_error', (err) => {
      showToast('Connection failed. Is the server running?');
      joinBtn.disabled = false;
      joinBtn.querySelector('span').textContent = 'Join Chat';
    });

    socket.on('init', (data) => {
      myId       = data.myId;
      myUsername = data.user.username;
      myColor    = data.user.color;

      // Show app
      joinOverlay.style.opacity = '0';
      joinOverlay.style.transition = 'opacity 0.4s ease';
      setTimeout(() => joinOverlay.classList.add('hidden'), 400);
      app.classList.remove('hidden');
      setTimeout(() => { msgInput.focus(); }, 500);

      // Update header
      myAvatar.style.background = myColor;
      myAvatar.textContent       = initials(myUsername);
      myUsernameEl.textContent   = myUsername;

      // Render current users + history
      renderUsers(data.users);
      renderHistory(data.history);
    });

    /* ── Incoming message ── */
    socket.on('message', (msg) => {
      appendMessage(msg);
    });

    /* ── Typing ── */
    socket.on('typing', ({ id, username, color, isTyping: typing }) => {
      if (id === myId) return;

      if (typing) {
        // Cancel auto-clear timer if exists
        if (typingUsers.has(id)) clearTimeout(typingUsers.get(id).timer);
        const timer = setTimeout(() => {
          typingUsers.delete(id);
          updateTypingUI();
        }, 3500);
        typingUsers.set(id, { username, color, timer });
      } else {
        if (typingUsers.has(id)) {
          clearTimeout(typingUsers.get(id).timer);
          typingUsers.delete(id);
        }
      }
      updateTypingUI();
    });

    /* ── Users update ── */
    socket.on('users_update', (users) => {
      renderUsers(users);
    });

    /* ── User joined ── */
    socket.on('user_joined', (user) => {
      if (user.id !== myId) showToast(`${user.username} joined`);
    });

    /* ── User left ── */
    socket.on('user_left', ({ username }) => {
      showToast(`${username} left`);
      // Clean up typing state
    });

    /* ── Disconnect ── */
    socket.on('disconnect', () => {
      showToast('Disconnected from server. Reconnecting…', 5000);
    });

    socket.on('reconnect', () => {
      showToast('Reconnected!');
    });
  }

  /* ─── HTML escape ─── */
  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  /* ─── Format message text (URLs, newlines) ─── */
  function formatMsgText(text) {
    const escaped = escapeHtml(text);
    const withLinks = escaped.replace(
      /(https?:\/\/[^\s<>"]+)/gi,
      `<a href="$1" target="_blank" rel="noopener" style="color:var(--accent);text-decoration:underline;text-underline-offset:2px;">$1</a>`
    );
    return withLinks.replace(/\n/g, '<br>');
  }

  function truncate(str, len) {
    return str.length > len ? str.slice(0, len) + '…' : str;
  }

  /* ─── Event Listeners ─── */

  // Join on button click
  joinBtn.addEventListener('click', join);

  // Join on Enter
  usernameInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') join();
  });

  // Auto-enable/disable join button
  usernameInput.addEventListener('input', () => {
    joinBtn.disabled = !usernameInput.value.trim();
  });
  joinBtn.disabled = true;

  // Send on button
  sendBtn.addEventListener('click', sendMessage);

  // Send on Enter (Shift+Enter for newline)
  msgInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      sendMessage();
    }
  });

  // Typing detection
  msgInput.addEventListener('input', () => {
    autoResize(msgInput);
    const hasText = msgInput.value.trim().length > 0;
    sendBtn.disabled = !hasText;
    if (hasText) {
      startTyping();
    } else {
      stopTyping();
    }
  });

  // Search toggle
  searchToggleBtn.addEventListener('click', () => {
    searchBar.classList.toggle('visible');
    if (searchBar.classList.contains('visible')) searchInput.focus();
    else searchInput.value = '';
  });

  // Basic message search (highlight)
  searchInput.addEventListener('input', () => {
    const q = searchInput.value.trim().toLowerCase();
    document.querySelectorAll('.bubble .msg-text').forEach(el => {
      const parent = el.closest('.msg-wrapper');
      if (!parent) return;
      if (!q) {
        parent.style.opacity = '1';
        return;
      }
      const matches = el.textContent.toLowerCase().includes(q);
      parent.style.opacity = matches ? '1' : '0.25';
    });
  });

  // Back button (mobile)
  backBtn.addEventListener('click', () => {
    app.classList.remove('chat-open');
  });

  // Open chat panel (mobile)
  globalRoomItem.addEventListener('click', () => {
    app.classList.add('chat-open');
    // Clear unread
    unreadCount = 0;
    unreadBadge.classList.add('hidden');
    document.title = 'ChatFlow';
  });

  // Visibility / focus for unread
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) {
      unreadCount = 0;
      unreadBadge.classList.add('hidden');
      document.title = 'ChatFlow';
    }
  });

  window.addEventListener('focus', () => {
    isChatVisible = true;
    unreadCount = 0;
    unreadBadge.classList.add('hidden');
    document.title = 'ChatFlow';
  });
  window.addEventListener('blur', () => { isChatVisible = false; });

  // Stop typing when leaving page
  window.addEventListener('beforeunload', stopTyping);

  // Initial resize
  autoResize(msgInput);

})();
