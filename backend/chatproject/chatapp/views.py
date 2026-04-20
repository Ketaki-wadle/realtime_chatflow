import json

from asgiref.sync import async_to_sync
from django.contrib.auth.models import User
from django.core.files.storage import default_storage
from django.core.paginator import Paginator
from django.db.models import Q
from django.http import JsonResponse
from django.views.decorators.csrf import csrf_exempt

from .models import Message, Room

try:
    from .socket import room_channel, sio
except ModuleNotFoundError:
    sio = None

    def room_channel(room_id):
        return f"room_{room_id}"


PAGE_SIZE = 20


def serialize_message(message):
    return {
        "id": message.id,
        "room_id": message.room_id,
        "sender": message.sender.username,
        "content": message.content,
        "content_type": message.content_type,
        "timestamp": message.timestamp.isoformat(),
        "image_url": message.image.url if message.image else None,
    }


def serialize_room(room):
    last_message = room.messages.order_by("-timestamp").first()
    return {
        "id": room.id,
        "name": room.name,
        "members": [user.username for user in room.members.all()],
        "last_message": serialize_message(last_message) if last_message else None,
    }


def get_or_create_users(usernames):
    clean_names = [name.strip() for name in usernames if name and name.strip()]
    users = []
    for username in clean_names:
        user, _ = User.objects.get_or_create(username=username)
        users.append(user)
    return users


def get_or_create_user(username):
    username = (username or "").strip()
    if not username:
        raise ValueError("Username is required")
    user, _ = User.objects.get_or_create(username=username)
    return user


def create_message_record(user, room, payload):
    content_type = payload.get("content_type", "text")
    message = Message(room=room, sender=user, content_type=content_type)

    if content_type == "image":
        image_path = payload.get("image_path") or payload.get("image")
        message.content = payload.get("message") or payload.get("content") or "Image"
        if image_path:
            message.image.name = image_path.replace("/media/", "")
    else:
        message.content = payload.get("message") or payload.get("content") or ""

    message.save()
    return Message.objects.select_related("sender", "room").get(id=message.id)


def safe_emit(event, payload, room_id=None):
    if sio is None:
        return

    try:
        target_room = room_channel(room_id) if room_id else None
        async_to_sync(sio.emit)(event, payload, room=target_room)
    except Exception:
        # The REST flow should still succeed even when the socket server is not handling events.
        pass


@csrf_exempt
def upload_file(request):
    if request.method != "POST" or not request.FILES.get("file"):
        return JsonResponse({"error": "No file uploaded"}, status=400)

    uploaded_file = request.FILES["file"]
    saved_path = default_storage.save(f"uploads/{uploaded_file.name}", uploaded_file)

    return JsonResponse(
        {
            "url": default_storage.url(saved_path),
            "path": saved_path,
            "name": uploaded_file.name,
        }
    )


@csrf_exempt
def messages_endpoint(request, room_id):
    try:
        room = Room.objects.get(id=room_id)
    except Room.DoesNotExist:
        return JsonResponse({"error": "Room not found"}, status=404)

    if request.method == "GET":
        search_term = (request.GET.get("search") or "").strip()
        messages = Message.objects.filter(room_id=room_id).select_related("sender", "room")

        if search_term:
            messages = messages.filter(
                Q(content__icontains=search_term) |
                Q(sender__username__icontains=search_term)
            )

        paginator = Paginator(messages, PAGE_SIZE)
        page_obj = paginator.get_page(request.GET.get("page", 1))

        return JsonResponse(
            {
                "messages": [serialize_message(message) for message in page_obj.object_list],
                "page": page_obj.number,
                "has_next": page_obj.has_next(),
                "has_previous": page_obj.has_previous(),
                "total_pages": paginator.num_pages,
                "page_size": PAGE_SIZE,
                "total_count": paginator.count,
                "search": search_term,
            }
        )

    if request.method != "POST":
        return JsonResponse({"error": "Invalid request"}, status=405)

    try:
        data = json.loads(request.body or "{}")
        user = get_or_create_user(data.get("username"))
    except json.JSONDecodeError:
        return JsonResponse({"error": "Invalid JSON payload"}, status=400)
    except ValueError as exc:
        return JsonResponse({"error": str(exc)}, status=400)

    room.members.add(user)
    message = create_message_record(user, room, data)
    payload = serialize_message(message)
    safe_emit("message", payload, room.id)
    safe_emit(
        "notification",
        {
            "room_id": room.id,
            "sender": "System",
            "content": f"New message from {user.username}",
            "content_type": "text",
        },
        room.id,
    )
    return JsonResponse({"ok": True, "message": payload}, status=201)


@csrf_exempt
def create_room(request):
    if request.method != "POST":
        return JsonResponse({"error": "Invalid request"}, status=405)

    try:
        data = json.loads(request.body or "{}")
    except json.JSONDecodeError:
        return JsonResponse({"error": "Invalid JSON payload"}, status=400)

    name = (data.get("name") or "").strip()
    member_usernames = data.get("members", [])

    if not name:
        return JsonResponse({"error": "Room name required"}, status=400)

    room, created = Room.objects.get_or_create(name=name)
    users = get_or_create_users(member_usernames)
    if users:
        room.members.add(*users)

    return JsonResponse(serialize_room(room), status=201 if created else 200)


def get_rooms(request):
    rooms = Room.objects.prefetch_related("members", "messages__sender").all().order_by("name")
    return JsonResponse({"rooms": [serialize_room(room) for room in rooms]})


@csrf_exempt
def join_room(request, room_id):
    if request.method != "POST":
        return JsonResponse({"error": "Invalid request"}, status=405)

    try:
        room = Room.objects.get(id=room_id)
        data = json.loads(request.body or "{}")
        user = get_or_create_user(data.get("username"))
    except Room.DoesNotExist:
        return JsonResponse({"error": "Room not found"}, status=404)
    except json.JSONDecodeError:
        return JsonResponse({"error": "Invalid JSON payload"}, status=400)
    except ValueError as exc:
        return JsonResponse({"error": str(exc)}, status=400)

    room.members.add(user)
    payload = {
        "room_id": room.id,
        "sender": "System",
        "content": f"{user.username} joined {room.name}",
        "content_type": "text",
    }
    safe_emit("notification", payload, room.id)
    return JsonResponse({"ok": True, "room": serialize_room(room)})


@csrf_exempt
def leave_room(request, room_id):
    if request.method != "POST":
        return JsonResponse({"error": "Invalid request"}, status=405)

    try:
        room = Room.objects.get(id=room_id)
        data = json.loads(request.body or "{}")
    except Room.DoesNotExist:
        return JsonResponse({"error": "Room not found"}, status=404)
    except json.JSONDecodeError:
        return JsonResponse({"error": "Invalid JSON payload"}, status=400)

    username = (data.get("username") or "").strip()
    if username:
        safe_emit(
            "notification",
            {
                "room_id": room.id,
                "sender": "System",
                "content": f"{username} left {room.name}",
                "content_type": "text",
            },
            room.id,
        )

    return JsonResponse({"ok": True})


@csrf_exempt
def clear_chat(request, room_id):
    if request.method != "POST":
        return JsonResponse({"error": "Invalid request"}, status=405)

    try:
        room = Room.objects.get(id=room_id)
        data = json.loads(request.body or "{}")
        user = get_or_create_user(data.get("username"))
    except Room.DoesNotExist:
        return JsonResponse({"error": "Room not found"}, status=404)
    except json.JSONDecodeError:
        return JsonResponse({"error": "Invalid JSON payload"}, status=400)
    except ValueError as exc:
        return JsonResponse({"error": str(exc)}, status=400)

    room.members.add(user)
    deleted_count, _ = Message.objects.filter(room=room).delete()
    payload = {
        "room_id": room.id,
        "room_name": room.name,
        "cleared_by": user.username,
        "deleted_count": deleted_count,
    }
    safe_emit("chat_cleared", payload, room.id)
    return JsonResponse({"ok": True, **payload})


def home(request):
    return JsonResponse({"message": "Backend is running"})
    
