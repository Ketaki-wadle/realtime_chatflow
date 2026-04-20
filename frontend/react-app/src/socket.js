import { io } from 'socket.io-client';

const SOCKET_URL = process.env.REACT_APP_SOCKET_URL || 'http://127.0.0.1:8000';

const socket = io(SOCKET_URL, {
  autoConnect: true,
  transports: ['websocket'],
  reconnection: true,
});

export default socket;
