-- QA cleanup: remove the two throwaway accounts used for the two-account tests.
--
-- Deleting the auth users cascades to profiles, and profiles cascade to posts,
-- comments, post_likes, post_saves, post_reposts and follows, so one delete is
-- enough. Run this only after the owner has confirmed a batch works: it removes
-- the only posts in the feed today.
--
-- The ids are fixed on purpose (they were created by hand), so this cannot hit
-- a real member.

delete from auth.identities where user_id in (
  '11111111-1111-4111-8111-111111111111',
  '22222222-2222-4222-8222-222222222222'
);

delete from auth.users where id in (
  '11111111-1111-4111-8111-111111111111',
  '22222222-2222-4222-8222-222222222222'
);

-- proof: every count below must be zero
select
  (select count(*) from auth.users where id in ('11111111-1111-4111-8111-111111111111','22222222-2222-4222-8222-222222222222')) as qa_users,
  (select count(*) from public.profiles where id in ('11111111-1111-4111-8111-111111111111','22222222-2222-4222-8222-222222222222')) as qa_profiles,
  (select count(*) from public.posts where author in ('11111111-1111-4111-8111-111111111111','22222222-2222-4222-8222-222222222222')) as qa_posts,
  (select count(*) from public.comments where author in ('11111111-1111-4111-8111-111111111111','22222222-2222-4222-8222-222222222222')) as qa_comments,
  (select count(*) from public.follows where follower in ('11111111-1111-4111-8111-111111111111','22222222-2222-4222-8222-222222222222') or followee in ('11111111-1111-4111-8111-111111111111','22222222-2222-4222-8222-222222222222')) as qa_follows;
