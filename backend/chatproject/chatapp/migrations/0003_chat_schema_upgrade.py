# Generated manually to align the existing schema with the real-time chat models.

from django.conf import settings
from django.db import migrations, models
import django.db.models.deletion


def migrate_message_data(apps, schema_editor):
    User = apps.get_model('auth', 'User')
    Room = apps.get_model('chatapp', 'Room')
    Message = apps.get_model('chatapp', 'Message')

    for message in Message.objects.all():
        username = (message.username or '').strip() or 'system'
        room_name = (message.legacy_room_name or '').strip() or 'general'

        user, _ = User.objects.get_or_create(username=username)
        room, _ = Room.objects.get_or_create(name=room_name)
        room.members.add(user)

        message.sender = user
        message.room = room
        message.save(update_fields=['sender', 'room'])


class Migration(migrations.Migration):

    dependencies = [
        ('chatapp', '0002_room'),
        migrations.swappable_dependency(settings.AUTH_USER_MODEL),
    ]

    operations = [
        migrations.RenameField(
            model_name='message',
            old_name='room',
            new_name='legacy_room_name',
        ),
        migrations.AddField(
            model_name='message',
            name='sender',
            field=models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.CASCADE, to=settings.AUTH_USER_MODEL),
        ),
        migrations.AddField(
            model_name='message',
            name='room',
            field=models.ForeignKey(blank=True, null=True, on_delete=django.db.models.deletion.CASCADE, related_name='messages', to='chatapp.room'),
        ),
        migrations.AddField(
            model_name='message',
            name='image',
            field=models.ImageField(blank=True, null=True, upload_to='uploads/'),
        ),
        migrations.AddField(
            model_name='message',
            name='is_read',
            field=models.BooleanField(default=False),
        ),
        migrations.AddField(
            model_name='room',
            name='members',
            field=models.ManyToManyField(related_name='rooms', to=settings.AUTH_USER_MODEL),
        ),
        migrations.AlterField(
            model_name='message',
            name='content',
            field=models.TextField(blank=True, null=True),
        ),
        migrations.AlterField(
            model_name='message',
            name='content_type',
            field=models.CharField(choices=[('text', 'Text'), ('image', 'Image')], max_length=10),
        ),
        migrations.AlterField(
            model_name='room',
            name='name',
            field=models.CharField(max_length=225, unique=True),
        ),
        migrations.RunPython(migrate_message_data, migrations.RunPython.noop),
        migrations.AlterField(
            model_name='message',
            name='sender',
            field=models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, to=settings.AUTH_USER_MODEL),
        ),
        migrations.AlterField(
            model_name='message',
            name='room',
            field=models.ForeignKey(on_delete=django.db.models.deletion.CASCADE, related_name='messages', to='chatapp.room'),
        ),
        migrations.RemoveField(
            model_name='message',
            name='username',
        ),
        migrations.RemoveField(
            model_name='message',
            name='legacy_room_name',
        ),
        migrations.RemoveField(
            model_name='room',
            name='created_at',
        ),
    ]
