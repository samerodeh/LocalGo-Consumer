-- Neither app records or plays chat audio and the bucket is empty.
-- Applied to the live project on 2026-12-22 (migration close_unused_chat_audio).
drop policy if exists "chat audio is publicly readable" on storage.objects;
drop policy if exists "authenticated can upload chat audio" on storage.objects;
drop policy if exists "authenticated can update chat audio" on storage.objects;
update storage.buckets set public = false where id = 'chat-audio';
