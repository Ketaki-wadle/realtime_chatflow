import axios from 'axios';

export const API_ROOT = process.env.REACT_APP_API_ROOT || 'http://127.0.0.1:8000';

const API = axios.create({
  baseURL: `${API_ROOT}/api/`,
});

export const toMediaUrl = (path) => {
  if (!path) {
    return '';
  }

  if (path.startsWith('http://') || path.startsWith('https://')) {
    return path;
  }

  return `${API_ROOT}${path}`;
};

export const createRoom = (name, members = []) => API.post('create-room/', { name, members });
export const getRooms = () => API.get('get-rooms/');
export const joinRoom = (roomId, username) => API.post(`rooms/${roomId}/join/`, { username });
export const leaveRoom = (roomId, username) => API.post(`rooms/${roomId}/leave/`, { username });
export const getMessages = (roomId, page = 1, search = '') => {
  const params = new URLSearchParams({ page: String(page) });

  if (search.trim()) {
    params.set('search', search.trim());
  }

  return API.get(`messages/${roomId}/?${params.toString()}`);
};
export const sendMessage = (roomId, payload) => API.post(`messages/${roomId}/`, payload);
export const clearChat = (roomId, username) => API.post(`messages/${roomId}/clear/`, { username });
export const uploadFile = (formData) =>
  API.post('upload/', formData, {
    headers: {
      'Content-Type': 'multipart/form-data',
    },
  });

export default API;
