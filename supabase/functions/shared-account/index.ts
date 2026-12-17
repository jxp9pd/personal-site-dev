import { createClient } from 'npm:@supabase/supabase-js@2.100.0';
import { createHandler } from './handler.mjs';

const url = Deno.env.get('SUPABASE_URL')!;
const options = { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } };
const admin = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, options);
const createAuth = () => createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, options).auth;

Deno.serve(createHandler({
  async lookup(username: string) {
    const { data, error } = await admin.rpc('email_for_username', { p_username: username });
    if (error) throw error;
    return data as string | null;
  },
  async signIn(email: string, password: string) {
    const { data, error } = await createAuth().signInWithPassword({ email, password });
    return { session: data.session, status: error?.status ?? 200 };
  },
  async recover(email: string) {
    const { error } = await createAuth().resetPasswordForEmail(email, { redirectTo: 'https://jpentakalos.com/reset-password.html' });
    if (error) throw error;
  },
  defer: (promise: Promise<void>) => EdgeRuntime.waitUntil(promise),
}));
