import os
from django.core.asgi import get_asgi_application
import socketio

os.environ.setdefault('DJANGO_SETTINGS_MODULE', 'chatproject.settings')

django_app = get_asgi_application()

from chatapp.socket import sio

application = socketio.ASGIApp(sio, django_app)