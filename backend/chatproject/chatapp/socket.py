from asgiref.sync import sync_to_async
from django.contrib.auth.models import User
import socketio

from chatapp.models import Message, Room

sio = socketio.AsyncServer(async_mode='asgi', cors_allowed_origins='*')


def room_channel(room_id):
    return f'room_{room_id}'


def serialize_message(message):
    return {
        'id': message.id,
        'room_id': message.room_id,
        'sender': message.sender.username,
        'content': message.content,
        'content_type': message.content_type,
        'timestamp': message.timestamp.isoformat(),
        'image_url': message.image.url if message.image else None,
    }


@sync_to_async
def get_or_create_user(username):
    username = (username or '').strip()
    if not username:
        raise ValueError('Username is required')
    user, _ = User.objects.get_or_create(username=username)
    return user


@sync_to_async
def get_room(room_id):
    return Room.objects.get(id=room_id)


@sync_to_async
def add_user_to_room(user, room):
    room.members.add(user)


@sync_to_async
def create_message(user, room, payload):
    content_type = payload.get('content_type', 'text')
    message = Message(room=room, sender=user, content_type=content_type)

    if content_type == 'image':
        image_path = payload.get('image_path') or payload.get('image')
        message.content = payload.get('message') or payload.get('content') or 'Image'
        if image_path:
            message.image.name = image_path.replace('/media/', '')
    else:
        message.content = payload.get('message') or payload.get('content') or ''

    message.save()
    return Message.objects.select_related('sender', 'room').get(id=message.id)


@sync_to_async
def clear_room_messages(room):
    deleted_count, _ = Message.objects.filter(room=room).delete()
    return deleted_count


@sio.event
async def connect(sid, environ):
    print('Connected:', sid)


@sio.event
async def disconnect(sid):
    print('Disconnected:', sid)


@sio.event
async def join(sid, data):
    try:
        room = await get_room(data['room_id'])
        user = await get_or_create_user(data.get('username'))
        await add_user_to_room(user, room)
        await sio.enter_room(sid, room_channel(room.id))

        payload = {
            'room_id': room.id,
            'sender': 'System',
            'content': f"{user.username} joined {room.name}",
            'content_type': 'text',
        }
        await sio.emit('notification', payload, room=room_channel(room.id), skip_sid=sid)
        return {'ok': True, 'room_id': room.id}
    except Room.DoesNotExist:
        return {'ok': False, 'error': 'Room not found'}
    except ValueError as exc:
        return {'ok': False, 'error': str(exc)}


@sio.event
async def leave(sid, data):
    try:
        room = await get_room(data['room_id'])
        username = (data.get('username') or '').strip()
        await sio.leave_room(sid, room_channel(room.id))
        if username:
            await sio.emit(
                'notification',
                {
                    'room_id': room.id,
                    'sender': 'System',
                    'content': f'{username} left {room.name}',
                    'content_type': 'text',
                },
                room=room_channel(room.id),
                skip_sid=sid,
            )
        return {'ok': True}
    except Room.DoesNotExist:
        return {'ok': False, 'error': 'Room not found'}


@sio.event
async def message(sid, data):
    try:
        room = await get_room(data['room_id'])
        user = await get_or_create_user(data.get('username'))
        await add_user_to_room(user, room)
        message = await create_message(user, room, data)
        payload = serialize_message(message)

        await sio.emit('message', payload, room=room_channel(room.id))
        await sio.emit(
            'notification',
            {
                'room_id': room.id,
                'sender': 'System',
                'content': f'New message from {user.username}',
                'content_type': 'text',
            },
            room=room_channel(room.id),
            skip_sid=sid,
        )
        return {'ok': True, 'message_id': message.id}
    except Room.DoesNotExist:
        return {'ok': False, 'error': 'Room not found'}
    except ValueError as exc:
        return {'ok': False, 'error': str(exc)}


@sio.event
async def clear_chat(sid, data):
    try:
        room = await get_room(data['room_id'])
        user = await get_or_create_user(data.get('username'))
        await add_user_to_room(user, room)
        deleted_count = await clear_room_messages(room)

        await sio.emit(
            'chat_cleared',
            {
                'room_id': room.id,
                'room_name': room.name,
                'cleared_by': user.username,
                'deleted_count': deleted_count,
            },
            room=room_channel(room.id),
        )
        return {'ok': True, 'deleted_count': deleted_count}
    except Room.DoesNotExist:
        return {'ok': False, 'error': 'Room not found'}
    except ValueError as exc:
        return {'ok': False, 'error': str(exc)}
