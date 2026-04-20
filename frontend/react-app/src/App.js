import React, { useEffect, useRef, useState } from 'react';

import './App.css';
import {
  clearChat,
  createRoom,
  getMessages,
  getRooms,
  joinRoom,
  leaveRoom,
  sendMessage,
  toMediaUrl,
  uploadFile,
} from './services/api';
import socket from './socket';

const emitWithAck = (event, payload, timeoutMs = 5000) =>
  new Promise((resolve) => {
    if (!socket.connected) {
      resolve({ ok: false, error: `Socket unavailable for ${event}` });
      return;
    }

    let settled = false;
    const timer = window.setTimeout(() => {
      if (!settled) {
        settled = true;
        resolve({ ok: false, error: `Timed out waiting for ${event}` });
      }
    }, timeoutMs);

    socket.emit(event, payload, (response) => {
      if (!settled) {
        settled = true;
        window.clearTimeout(timer);
        resolve(response || { ok: false, error: `No response from ${event}` });
      }
    });
  });

const buildToast = (type, title, text) => ({
  id: `${type}-${Date.now()}-${Math.random().toString(16).slice(2)}`,
  type,
  title,
  text,
});

const formatDayLabel = (timestamp) =>
  new Date(timestamp).toLocaleDateString([], {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });

const matchesSearch = (entry, term) => {
  const normalizedTerm = term.trim().toLowerCase();
  if (!normalizedTerm) {
    return true;
  }

  const sender = (entry.sender || '').toLowerCase();
  const content = (entry.content || '').toLowerCase();
  return sender.includes(normalizedTerm) || content.includes(normalizedTerm);
};

const shouldUseHttpFallback = (response) =>
  response?.ok === false &&
  (
    response.error?.startsWith('Timed out waiting for') ||
    response.error?.startsWith('Socket unavailable for')
  );

function App() {
  const [username, setUsername] = useState('');
  const [roomName, setRoomName] = useState('');
  const [roomMembers, setRoomMembers] = useState('');
  const [rooms, setRooms] = useState([]);
  const [currentRoom, setCurrentRoom] = useState(null);
  const [message, setMessage] = useState('');
  const [messages, setMessages] = useState([]);
  const [currentPage, setCurrentPage] = useState(1);
  const [hasNextPage, setHasNextPage] = useState(false);
  const [totalMessages, setTotalMessages] = useState(0);
  const [historySearchInput, setHistorySearchInput] = useState('');
  const [activeHistorySearch, setActiveHistorySearch] = useState('');
  const [selectedFile, setSelectedFile] = useState(null);
  const [previewUrl, setPreviewUrl] = useState('');
  const [status, setStatus] = useState('Connecting...');
  const [isBusy, setIsBusy] = useState(false);
  const [toastNotifications, setToastNotifications] = useState([]);
  const [isClearDialogOpen, setIsClearDialogOpen] = useState(false);
  const [notificationPermission, setNotificationPermission] = useState(
    typeof window !== 'undefined' && 'Notification' in window ? Notification.permission : 'unsupported'
  );
  const currentRoomRef = useRef(null);
  const usernameRef = useRef('');
  const messageListRef = useRef(null);
  const historyActionRef = useRef('replace');
  const olderLoadSnapshotRef = useRef(null);

  useEffect(() => {
    fetchRooms();
  }, []);

  useEffect(() => {
    currentRoomRef.current = currentRoom;
  }, [currentRoom]);

  useEffect(() => {
    usernameRef.current = username.trim();
  }, [username]);

  const pushToast = (toast) => {
    setToastNotifications((prev) => [...prev.slice(-3), toast]);
    window.setTimeout(() => {
      setToastNotifications((prev) => prev.filter((item) => item.id !== toast.id));
    }, 4500);
  };

  const showBrowserNotification = (title, body) => {
    if (typeof window === 'undefined' || !('Notification' in window)) {
      return;
    }

    if (Notification.permission === 'granted' && document.visibilityState !== 'visible') {
      new Notification(title, { body });
    }
  };

  useEffect(() => {
    const listElement = messageListRef.current;
    if (!listElement) {
      return;
    }

    if (historyActionRef.current === 'prepend' && olderLoadSnapshotRef.current) {
      const snapshot = olderLoadSnapshotRef.current;
      listElement.scrollTop = listElement.scrollHeight - snapshot.scrollHeight + snapshot.scrollTop;
      olderLoadSnapshotRef.current = null;
      return;
    }

    if (historyActionRef.current === 'replace' || historyActionRef.current === 'append') {
      listElement.scrollTop = listElement.scrollHeight;
    }
  }, [messages]);

  useEffect(() => {
    const handleConnect = () => {
      setStatus('Live connection ready');
      pushToast(buildToast('success', 'Connected', 'Socket connection is active.'));
    };

    const handleDisconnect = () => {
      setStatus('Socket disconnected');
      pushToast(buildToast('warning', 'Disconnected', 'Trying to reconnect to live chat.'));
    };

    const handleMessage = (incomingMessage) => {
      if (currentRoomRef.current?.id === incomingMessage.room_id && matchesSearch(incomingMessage, activeHistorySearch)) {
        historyActionRef.current = 'append';
        setMessages((prev) => [...prev, incomingMessage]);
        setTotalMessages((prev) => prev + 1);
      }

      const isOwnMessage = incomingMessage.sender === usernameRef.current;
      if (!isOwnMessage) {
        const roomNameLabel = currentRoomRef.current?.id === incomingMessage.room_id
          ? currentRoomRef.current.name
          : `Room ${incomingMessage.room_id}`;
        const preview = incomingMessage.content_type === 'image'
          ? 'shared an image'
          : incomingMessage.content;
        pushToast(buildToast('info', `${incomingMessage.sender} in ${roomNameLabel}`, preview || 'New message'));
        showBrowserNotification(`${incomingMessage.sender} sent a message`, preview || 'Open chat to view it.');
      }

      fetchRooms();
    };

    const handleNotification = (notification) => {
      if (currentRoomRef.current?.id === notification.room_id && matchesSearch(notification, activeHistorySearch)) {
        historyActionRef.current = 'append';
        setMessages((prev) => [
          ...prev,
          {
            id: `system-${Date.now()}`,
            ...notification,
          },
        ]);
        setTotalMessages((prev) => prev + 1);
      }

      setStatus(notification.content);
      pushToast(buildToast('notice', 'Room update', notification.content));
      showBrowserNotification('Chat notification', notification.content);
    };

    const handleChatCleared = (payload) => {
      if (currentRoomRef.current?.id === payload.room_id) {
        historyActionRef.current = 'replace';
        setMessages([]);
        setTotalMessages(0);
        setCurrentPage(1);
        setHasNextPage(false);
      }

      setStatus(`${payload.cleared_by} cleared ${payload.room_name}`);
      pushToast(buildToast('warning', 'Chat cleared', `${payload.cleared_by} cleared ${payload.room_name}.`));
      showBrowserNotification('Chat cleared', `${payload.cleared_by} cleared ${payload.room_name}.`);
      fetchRooms();
    };

    socket.on('connect', handleConnect);
    socket.on('disconnect', handleDisconnect);
    socket.on('message', handleMessage);
    socket.on('notification', handleNotification);
    socket.on('chat_cleared', handleChatCleared);

    return () => {
      socket.off('connect', handleConnect);
      socket.off('disconnect', handleDisconnect);
      socket.off('message', handleMessage);
      socket.off('notification', handleNotification);
      socket.off('chat_cleared', handleChatCleared);
    };
  }, [activeHistorySearch]);

  useEffect(() => {
    if (!selectedFile) {
      setPreviewUrl('');
      return undefined;
    }

    const nextPreview = URL.createObjectURL(selectedFile);
    setPreviewUrl(nextPreview);

    return () => URL.revokeObjectURL(nextPreview);
  }, [selectedFile]);

  const requestBrowserNotifications = async () => {
    if (typeof window === 'undefined' || !('Notification' in window)) {
      setNotificationPermission('unsupported');
      return;
    }

    const permission = await Notification.requestPermission();
    setNotificationPermission(permission);
    if (permission === 'granted') {
      pushToast(buildToast('success', 'Browser notifications on', 'You will get alerts for new chat activity.'));
    }
  };

  const fetchRooms = async () => {
    try {
      const response = await getRooms();
      setRooms(response.data.rooms);
    } catch (error) {
      console.error(error);
      setStatus('Unable to load rooms');
    }
  };

  const loadMessages = async (roomId, pageNumber, replace = false, searchTerm = activeHistorySearch) => {
    const response = await getMessages(roomId, pageNumber, searchTerm);
    const orderedMessages = [...response.data.messages].reverse();

    historyActionRef.current = replace ? 'replace' : 'prepend';
    setCurrentPage(response.data.page);
    setHasNextPage(response.data.has_next);
    setTotalMessages(response.data.total_count || orderedMessages.length);
    setMessages((prev) => (replace ? orderedMessages : [...orderedMessages, ...prev]));
  };

  const handleCreateRoom = async () => {
    const trimmedName = roomName.trim();
    if (!trimmedName) {
      setStatus('Enter a room name first');
      return;
    }

    try {
      setIsBusy(true);
      const members = roomMembers
        .split(',')
        .map((member) => member.trim())
        .filter(Boolean);
      const response = await createRoom(trimmedName, members);
      await fetchRooms();
      setRoomName('');
      setRoomMembers('');
      setStatus(`Room ${response.data.name} is ready`);
      pushToast(buildToast('success', 'Room created', `${response.data.name} is ready for live chat.`));
    } catch (error) {
      console.error(error);
      setStatus('Unable to create room');
    } finally {
      setIsBusy(false);
    }
  };

  const handleJoinRoom = async (room) => {
    const trimmedUsername = username.trim();
    if (!trimmedUsername) {
      setStatus('Enter your username before joining');
      return;
    }

    try {
      setIsBusy(true);
      if (currentRoomRef.current?.id && currentRoomRef.current.id !== room.id) {
        const leaveResponse = await emitWithAck('leave', {
          username: trimmedUsername,
          room_id: currentRoomRef.current.id,
        });
        if (shouldUseHttpFallback(leaveResponse)) {
          await leaveRoom(currentRoomRef.current.id, trimmedUsername);
        }
      }

      setHistorySearchInput('');
      setActiveHistorySearch('');
      setCurrentRoom(room);
      await loadMessages(room.id, 1, true, '');
      const response = await emitWithAck('join', {
        username: trimmedUsername,
        room_id: room.id,
      });

      if (response?.ok === false) {
        if (shouldUseHttpFallback(response)) {
          await joinRoom(room.id, trimmedUsername);
          setStatus(`Joined ${room.name}`);
          pushToast(buildToast('notice', 'Limited live mode', 'Joined using HTTP fallback because the socket server did not acknowledge.'));
        } else {
          setStatus(response.error || 'Unable to join room');
          return;
        }
      } else {
        setStatus(`Joined ${room.name}`);
      }

      pushToast(buildToast('success', 'Joined room', `You are now listening to ${room.name}.`));
      await fetchRooms();
    } catch (error) {
      console.error(error);
      setStatus('Unable to join room');
    } finally {
      setIsBusy(false);
    }
  };

  const handleSearchHistory = async () => {
    if (!currentRoom) {
      return;
    }

    try {
      setIsBusy(true);
      const searchTerm = historySearchInput.trim();
      setActiveHistorySearch(searchTerm);
      await loadMessages(currentRoom.id, 1, true, searchTerm);
      setStatus(searchTerm ? `Showing results for "${searchTerm}"` : 'Showing full room history');
    } catch (error) {
      console.error(error);
      setStatus('Unable to search message history');
    } finally {
      setIsBusy(false);
    }
  };

  const handleClearSearch = async () => {
    if (!currentRoom) {
      return;
    }

    try {
      setIsBusy(true);
      setHistorySearchInput('');
      setActiveHistorySearch('');
      await loadMessages(currentRoom.id, 1, true, '');
      setStatus('Showing full room history');
    } catch (error) {
      console.error(error);
      setStatus('Unable to reset history search');
    } finally {
      setIsBusy(false);
    }
  };

  const handleLoadOlder = async () => {
    if (!currentRoom || !hasNextPage) {
      return;
    }

    try {
      setIsBusy(true);
      const listElement = messageListRef.current;
      if (listElement) {
        olderLoadSnapshotRef.current = {
          scrollHeight: listElement.scrollHeight,
          scrollTop: listElement.scrollTop,
        };
      }
      await loadMessages(currentRoom.id, currentPage + 1, false, activeHistorySearch);
    } catch (error) {
      console.error(error);
      setStatus('Unable to load older messages');
    } finally {
      setIsBusy(false);
    }
  };

  const handleJumpToLatest = () => {
    const listElement = messageListRef.current;
    if (listElement) {
      listElement.scrollTop = listElement.scrollHeight;
    }
  };

  const handleOpenClearDialog = () => {
    if (!currentRoom) {
      return;
    }
    setIsClearDialogOpen(true);
  };

  const handleCloseClearDialog = () => {
    setIsClearDialogOpen(false);
  };

  const handleConfirmClearChat = async () => {
    const trimmedUsername = username.trim();
    if (!currentRoom || !trimmedUsername) {
      setStatus('Enter your username before clearing chat');
      return;
    }

    try {
      setIsBusy(true);
      const response = await emitWithAck('clear_chat', {
        username: trimmedUsername,
        room_id: currentRoom.id,
      });

      if (response?.ok === false) {
        if (shouldUseHttpFallback(response)) {
          await clearChat(currentRoom.id, trimmedUsername);
          historyActionRef.current = 'replace';
          setMessages([]);
          setTotalMessages(0);
          setCurrentPage(1);
          setHasNextPage(false);
          setStatus(`Cleared ${currentRoom.name}`);
          pushToast(buildToast('notice', 'Limited live mode', 'Chat was cleared using HTTP fallback.'));
        } else {
          setStatus(response.error || 'Unable to clear chat');
          pushToast(buildToast('warning', 'Clear chat failed', response.error || 'Unable to clear chat.'));
          return;
        }
      }

      setIsClearDialogOpen(false);
      await fetchRooms();
    } catch (error) {
      console.error(error);
      setStatus('Unable to clear chat');
    } finally {
      setIsBusy(false);
    }
  };

  const handleSendMessage = async () => {
    const trimmedMessage = message.trim();
    const trimmedUsername = username.trim();
    if (!trimmedMessage || !currentRoom || !trimmedUsername) {
      return;
    }

    try {
      const payload = {
        username: trimmedUsername,
        room_id: currentRoom.id,
        message: trimmedMessage,
        content_type: 'text',
      };
      const response = await emitWithAck('message', payload);

      if (response?.ok === false) {
        if (shouldUseHttpFallback(response)) {
          const fallbackResponse = await sendMessage(currentRoom.id, payload);
          const savedMessage = fallbackResponse.data.message;
          if (matchesSearch(savedMessage, activeHistorySearch)) {
            historyActionRef.current = 'append';
            setMessages((prev) => [...prev, savedMessage]);
            setTotalMessages((prev) => prev + 1);
          }
          setStatus('Message sent');
          pushToast(buildToast('notice', 'Limited live mode', 'Message was sent using HTTP fallback.'));
          await fetchRooms();
        } else {
          setStatus(response.error || 'Unable to send message');
          return;
        }
      }

      setMessage('');
    } catch (error) {
      console.error(error);
      setStatus('Unable to send message');
    }
  };

  const handleUploadImage = async () => {
    const trimmedUsername = username.trim();
    if (!selectedFile || !currentRoom || !trimmedUsername) {
      return;
    }

    try {
      setIsBusy(true);
      const formData = new FormData();
      formData.append('file', selectedFile);
      const uploadResponse = await uploadFile(formData);
      const payload = {
        username: trimmedUsername,
        room_id: currentRoom.id,
        message: selectedFile.name,
        content_type: 'image',
        image: uploadResponse.data.url,
        image_path: uploadResponse.data.path,
      };
      const response = await emitWithAck('message', payload);

      if (response?.ok === false) {
        if (shouldUseHttpFallback(response)) {
          const fallbackResponse = await sendMessage(currentRoom.id, payload);
          const savedMessage = fallbackResponse.data.message;
          if (matchesSearch(savedMessage, activeHistorySearch)) {
            historyActionRef.current = 'append';
            setMessages((prev) => [...prev, savedMessage]);
            setTotalMessages((prev) => prev + 1);
          }
          setStatus(`Shared ${uploadResponse.data.name}`);
          pushToast(buildToast('notice', 'Limited live mode', 'Image was sent using HTTP fallback.'));
          await fetchRooms();
        } else {
          setStatus(response.error || 'Unable to upload image');
          return;
        }
      }

      setSelectedFile(null);
      setStatus(`Shared ${uploadResponse.data.name}`);
      pushToast(buildToast('success', 'Image shared', `${uploadResponse.data.name} was sent to the room.`));
    } catch (error) {
      console.error(error);
      setStatus('Unable to upload image');
    } finally {
      setIsBusy(false);
    }
  };

  const handleMessageKeyDown = (event) => {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      handleSendMessage();
    }
  };

  const handleHistorySearchKeyDown = (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      handleSearchHistory();
    }
  };

  const messageFeed = [];
  let previousDayLabel = '';

  messages.forEach((entry) => {
    if (entry.timestamp) {
      const dayLabel = formatDayLabel(entry.timestamp);
      if (dayLabel !== previousDayLabel) {
        messageFeed.push({
          id: `day-${dayLabel}`,
          type: 'day-divider',
          label: dayLabel,
        });
        previousDayLabel = dayLabel;
      }
    }

    messageFeed.push({
      ...entry,
      type: 'message',
    });
  });

  return (
    <div className="app-shell">
      <div className="toast-stack" aria-live="polite" aria-label="real-time notifications">
        {toastNotifications.map((toast) => (
          <article key={toast.id} className={`toast-card ${toast.type}`}>
            <strong>{toast.title}</strong>
            <p>{toast.text}</p>
          </article>
        ))}
      </div>

      {isClearDialogOpen ? (
        <div className="dialog-backdrop" role="presentation" onClick={handleCloseClearDialog}>
          <section
            className="dialog-card"
            role="dialog"
            aria-modal="true"
            aria-labelledby="clear-chat-title"
            onClick={(event) => event.stopPropagation()}
          >
            <p className="eyebrow">Room action</p>
            <h3 id="clear-chat-title">Clear chat history?</h3>
            <p className="dialog-copy">
              This will remove all messages from <strong>{currentRoom?.name}</strong> for everyone currently in the room.
            </p>
            <p className="dialog-copy muted">Current visible messages: {totalMessages}</p>
            <div className="dialog-actions">
              <button className="ghost-button" onClick={handleCloseClearDialog} type="button">
                Cancel
              </button>
              <button className="danger-button" onClick={handleConfirmClearChat} type="button" disabled={isBusy}>
                Clear chat
              </button>
            </div>
          </section>
        </div>
      ) : null}

      <aside className="sidebar">
        <div className="panel hero-panel">
          <p className="eyebrow">ChatFlow</p>
          <h1>Real-time group chat</h1>
          <p className="hero-copy">
            Rooms, text, image sharing, live delivery, and paginated history on one screen.
          </p>
          <p className="status-pill">{status}</p>
          <button
            className="notification-button"
            onClick={requestBrowserNotifications}
            type="button"
            disabled={notificationPermission === 'granted' || notificationPermission === 'unsupported'}
          >
            {notificationPermission === 'granted'
              ? 'Browser notifications on'
              : notificationPermission === 'unsupported'
                ? 'Browser notifications unavailable'
                : 'Enable browser notifications'}
          </button>
        </div>

        <div className="panel form-panel">
          <label className="field-label" htmlFor="username">Username</label>
          <input
            id="username"
            className="text-input"
            placeholder="Enter your username"
            value={username}
            onChange={(event) => setUsername(event.target.value)}
          />

          <div className="room-builder">
            <div>
              <label className="field-label" htmlFor="room-name">New room</label>
              <input
                id="room-name"
                className="text-input"
                placeholder="Design review"
                value={roomName}
                onChange={(event) => setRoomName(event.target.value)}
              />
            </div>
            <div>
              <label className="field-label" htmlFor="room-members">Members</label>
              <input
                id="room-members"
                className="text-input"
                placeholder="alex, sam, priya"
                value={roomMembers}
                onChange={(event) => setRoomMembers(event.target.value)}
              />
            </div>
            <button className="primary-button" onClick={handleCreateRoom} disabled={isBusy}>
              Create room
            </button>
          </div>
        </div>

        <div className="panel rooms-panel">
          <div className="panel-heading">
            <h2>Rooms</h2>
            <span>{rooms.length}</span>
          </div>

          <div className="room-list">
            {rooms.length === 0 ? (
              <p className="empty-state">No rooms yet. Create the first one.</p>
            ) : (
              rooms.map((room) => (
                <button
                  key={room.id}
                  className={`room-card ${currentRoom?.id === room.id ? 'active' : ''}`}
                  onClick={() => handleJoinRoom(room)}
                  type="button"
                >
                  <div className="room-card-top">
                    <strong>{room.name}</strong>
                    <span>{room.members.length} members</span>
                  </div>
                  <p>
                    {room.last_message
                      ? `${room.last_message.sender}: ${room.last_message.content || 'Image shared'}`
                      : 'No messages yet'}
                  </p>
                </button>
              ))
            )}
          </div>
        </div>
      </aside>

      <main className="chat-stage">
        <section className="chat-header panel">
          <div>
            <p className="eyebrow">Active room</p>
            <h2>{currentRoom ? currentRoom.name : 'Select a room'}</h2>
          </div>
          <div className="member-stack">
            {currentRoom?.members?.length ? currentRoom.members.join(', ') : 'Room members appear here'}
          </div>
        </section>

        <section className="chat-panel panel">
          {currentRoom ? (
            <>
              <div className="history-toolbar">
                <div>
                  <span className="history-title">Message history</span>
                  <p className="history-summary">
                    {activeHistorySearch
                      ? `Found ${totalMessages} matches for "${activeHistorySearch}"`
                      : `Showing ${messages.length} of ${totalMessages} messages`}
                  </p>
                </div>
                <div className="history-actions">
                  <button className="ghost-button" onClick={handleJumpToLatest} disabled={!messages.length}>
                    Jump to latest
                  </button>
                  <button className="ghost-button" onClick={handleLoadOlder} disabled={!hasNextPage || isBusy}>
                    Load older
                  </button>
                  <button className="danger-button subtle" onClick={handleOpenClearDialog} disabled={isBusy || !currentRoom}>
                    Clear chat
                  </button>
                </div>
              </div>

              <div className="history-search-bar">
                <input
                  className="text-input history-search-input"
                  placeholder="Search by text or sender"
                  value={historySearchInput}
                  onChange={(event) => setHistorySearchInput(event.target.value)}
                  onKeyDown={handleHistorySearchKeyDown}
                />
                <button className="ghost-button" onClick={handleSearchHistory} disabled={isBusy}>
                  Search history
                </button>
                <button
                  className="ghost-button"
                  onClick={handleClearSearch}
                  disabled={isBusy || (!activeHistorySearch && !historySearchInput)}
                >
                  Clear
                </button>
              </div>

              <div ref={messageListRef} className="message-list" aria-label="message history">
                {messageFeed.length === 0 ? (
                  <p className="empty-state">
                    {activeHistorySearch ? 'No messages match this search yet.' : 'No messages yet. Send the first one.'}
                  </p>
                ) : (
                  messageFeed.map((entry) =>
                    entry.type === 'day-divider' ? (
                      <div key={entry.id} className="day-divider">
                        <span>{entry.label}</span>
                      </div>
                    ) : (
                      <article
                        key={entry.id || `${entry.sender}-${entry.timestamp || entry.content}`}
                        className={`message-bubble ${entry.sender === username ? 'self' : ''} ${
                          entry.sender === 'System' ? 'system' : ''
                        }`}
                      >
                        <div className="message-meta">
                          <strong>{entry.sender}</strong>
                          <span>{entry.timestamp ? new Date(entry.timestamp).toLocaleString() : 'Live update'}</span>
                        </div>
                        {entry.content_type === 'image' ? (
                          <div className="image-message">
                            <img src={toMediaUrl(entry.image_url)} alt={entry.content || 'Shared upload'} />
                            <span>{entry.content}</span>
                          </div>
                        ) : (
                          <p>{entry.content}</p>
                        )}
                      </article>
                    )
                  )
                )}
              </div>

              <div className="composer">
                <textarea
                  className="composer-input"
                  placeholder="Type a message"
                  rows="3"
                  value={message}
                  onChange={(event) => setMessage(event.target.value)}
                  onKeyDown={handleMessageKeyDown}
                />
                <div className="composer-actions">
                  <button className="primary-button" onClick={handleSendMessage} disabled={isBusy || !message.trim()}>
                    Send message
                  </button>
                </div>
              </div>

              <div className="upload-panel">
                <label className="upload-control" htmlFor="image-upload">
                  <span>Choose image</span>
                  <input
                    id="image-upload"
                    type="file"
                    accept="image/*"
                    onChange={(event) => setSelectedFile(event.target.files?.[0] || null)}
                  />
                </label>
                <button className="ghost-button" onClick={handleUploadImage} disabled={isBusy || !selectedFile}>
                  Share image
                </button>
              </div>

              {previewUrl ? (
                <div className="preview-card">
                  <img src={previewUrl} alt="Upload preview" />
                  <span>{selectedFile?.name}</span>
                </div>
              ) : null}
            </>
          ) : (
            <div className="empty-chat">
              <h3>Pick a room to start chatting</h3>
              <p>Join an existing room or create a fresh one with assigned members.</p>
            </div>
          )}
        </section>
      </main>
    </div>
  );
}

export default App;
