# chatflow-realtime
A full-stack real-time chat application using Django, React, WebSockets, and PostgreSQL 

🔥 Real-Time Chat Application (Django + React)

A full-stack real-time chat application built using Django (Backend) and React (Frontend) with support for:

💬 Real-time messaging
🏠 Chat rooms
📷 Image/file sharing
📜 Message history with pagination
🚀 Features
Create and join chat rooms
Send & receive messages instantly
Upload and share images
View previous messages (pagination support)
Simple and clean UI
REST APIs + Real-time communication
🛠️ Tech Stack
Backend
Django
Django REST (basic APIs)
SQLite (default DB)
FileSystemStorage (for uploads)
Frontend
React.js
Axios
Socket.IO (for real-time communication)
📁 Project Structure
chat-app/
│
├── backend/
│   ├── chatproject/
│   │   ├── chatproject/
│   │   │   ├── settings.py
│   │   │   ├── urls.py
│   │   │   ├── asgi.py
│   │   │
│   │   ├── chatapp/
│   │   │   ├── models.py
│   │   │   ├── views.py
│   │   │   ├── urls.py
│   │
│   ├── media/uploads/   (uploaded images)
│
├── frontend/
│   ├── react-app/
│   │   ├── src/
│   │   │   ├── App.js
│   │   │   ├── api.js
│   │   │   ├── socket.js
⚙️ Backend Setup
1. Navigate to backend
cd backend
2. Create virtual environment
python -m venv venv
3. Activate environment
venv\Scripts\activate   # Windows
4. Install dependencies
pip install django pillow django-cors-headers
5. Run migrations
python manage.py makemigrations
python manage.py migrate
6. Start server
python manage.py runserver

Backend runs on:

http://127.0.0.1:8000/
⚙️ Frontend Setup
1. Navigate to frontend
cd frontend/react-app
2. Install dependencies
npm install
3. Start React app
npm start

Frontend runs on:

http://localhost:3000/
🔌 API Endpoints
Method	Endpoint	Description
POST	/api/create-room/	Create new room
GET	/api/get-rooms/	Get all rooms
GET	/api/messages/<room_id>/	Get messages
POST	/api/upload/	Upload image
🔄 Real-Time Communication (WebSockets)
WebSockets enable instant message delivery
Instead of HTTP request/response, connection stays open
Used for:
Sending messages instantly
Receiving messages live without refresh
🧠 How It Works
User enters username
Creates or joins a room
React sends API request → Django backend
Messages stored in database
WebSocket sends message to all users instantly
UI updates in real-time
📸 File Upload
Images are uploaded to:
/media/uploads/
Stored using Django FileSystemStorage
⚠️ Common Issues & Fixes
❌ CORS Error

✔ Install and enable:

pip install django-cors-headers
❌ ImageField Error

✔ Install:

pip install pillow
❌ Axios Network Error

✔ Ensure backend is running
✔ Check API base URL

🌟 Future Improvements
Authentication (JWT / Login system)
Typing indicators
Read receipts
Online/offline status
Notifications

👩‍💻 Author
Ketaki Wadle

📌 Summary
This project demonstrates:

Full-stack development
REST API integration
Real-time communication
File handling
Frontend + Backend integration
