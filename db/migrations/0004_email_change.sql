-- Changing the account email: the new address waits here until the link sent to it is clicked.

ALTER TABLE auth_tokens ADD COLUMN new_email TEXT;
