from django.conf import settings
from django.conf.urls.static import static
from django.contrib import admin
from django.urls import path

from chatapp.views import clear_chat, create_room, get_rooms, home, join_room, leave_room, messages_endpoint, upload_file

urlpatterns = [
    path('admin/', admin.site.urls),
    path('api/upload/', upload_file),
    path('api/messages/<int:room_id>/', messages_endpoint),
    path('api/messages/<int:room_id>/clear/', clear_chat),
    path('api/create-room/', create_room),
    path('api/get-rooms/', get_rooms),
    path('api/rooms/<int:room_id>/join/', join_room),
    path('api/rooms/<int:room_id>/leave/', leave_room),
    path('', home),
]

if settings.DEBUG:
    urlpatterns += static(settings.MEDIA_URL, document_root=settings.MEDIA_ROOT)
