-- English as a second language. The enum value is added in its own migration because
-- PostgreSQL does not allow a new enum value to be used in the transaction that adds it.
alter type public.locale_code add value if not exists 'en';
