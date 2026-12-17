// Settings read from the Edge Function environment (supabase/functions/.env locally).
export const env = {
  supabaseUrl: Deno.env.get('SUPABASE_URL')!,
  serviceKey: Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? Deno.env.get('SUPABASE_SECRET_KEY')!,
  anonKey: Deno.env.get('SUPABASE_ANON_KEY') ?? Deno.env.get('SUPABASE_PUBLISHABLE_KEY')!,
  appName: Deno.env.get('APP_NAME') ?? '#######',
  siteUrl: Deno.env.get('SITE_URL') ?? 'http://127.0.0.1:5173',
  inboundNumber: Deno.env.get('INBOUND_NUMBER') ?? '+15550100000',
  devPhone: Deno.env.get('DEV_PHONE_ENABLED') === 'true',
  cronSecret: Deno.env.get('CRON_SECRET') ?? '',
  twilio: {
    sid: Deno.env.get('TWILIO_ACCOUNT_SID') ?? '',
    token: Deno.env.get('TWILIO_AUTH_TOKEN') ?? '',
    from: Deno.env.get('TWILIO_FROM') ?? '',
    whatsappFrom: Deno.env.get('TWILIO_WHATSAPP_FROM') ?? '',
    // The exact public URL Twilio posts to; needed to check its signature.
    webhookUrl: Deno.env.get('TWILIO_WEBHOOK_URL') ?? '',
  },
}

export const twilioEnabled = () => !!(env.twilio.sid && env.twilio.token && env.twilio.from)
