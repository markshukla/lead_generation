# from django.test import TestCase

# # Create your tests here.
# # authentication/tests.py
# from django.test import TestCase
# from django.contrib.auth import get_user_model
# from django.core import mail
# from unittest.mock import patch

# User = get_user_model()

# class WelcomeEmailSignalTest(TestCase):
#     def test_welcome_email_sent_on_creation(self):
#         """Test that an email is sent when a user is created."""
        
#         # Create a user
#         user = User.objects.create_user(
#             email="signal_test@example.com",
#             password="password123"
#         )

#         # Check email outbox
#         self.assertEqual(len(mail.outbox), 1)
#         email = mail.outbox[0]
        
#         self.assertEqual(email.subject, "Welcome to Our Platform")
#         self.assertIn(user.email, email.to)
#         # Check if fallback or HTML content was used (depending on your template existence)
#         # self.assertIn("Welcome", email.body) 

#     @patch('core.mail.send_mail_func')
#     def test_fallback_mechanism(self, mock_send_func):
#         """Test that fallback text email sends if HTML template fails."""
        
#         # Make the primary HTML email function raise an error
#         mock_send_func.side_effect = Exception("Template missing!")
        
#         User.objects.create_user(
#             email="fallback_test@example.com",
#             password="password123"
#         )
        
#         # Should still have sent 1 email (the fallback one)
#         self.assertEqual(len(mail.outbox), 1)
#         self.assertEqual(mail.outbox[0].subject, "Welcome to Our Platform")
#         # Verify it's the plain text version
#         self.assertIn("Best regards", mail.outbox[0].body)
#         self.assertIn("The BuildmycvTeam", mail.outbox[0].body)