import json
from channels.generic.websocket import AsyncWebsocketConsumer

class WhatsAppConsumer(AsyncWebsocketConsumer):
    async def connect(self):
        self.contact_id = self.scope['url_route']['kwargs']['contact_id']
        self.room_group_name = f'whatsapp_{self.contact_id}'

        # Join room group
        await self.channel_layer.group_add(
            self.room_group_name,
            self.channel_name
        )

        await self.accept()

    async def disconnect(self, close_code):
        # Leave room group
        await self.channel_layer.group_discard(
            self.room_group_name,
            self.channel_name
        )

    # Receive message from WebSocket (from client)
    async def receive(self, text_data):
        # Currently, sending messages is handled via HTTP API,
        # but we could handle it here as well if needed.
        pass

    # Receive message from room group (from Celery/Signals)
    async def chat_message(self, event):
        message = event['message']

        # Send message to WebSocket
        await self.send(text_data=json.dumps({
            'type': 'new_message',
            'message': message
        }))
        
    async def message_status_update(self, event):
        message = event['message']
        
        # Send status update to WebSocket
        await self.send(text_data=json.dumps({
            'type': 'status_update',
            'message': message
        }))
