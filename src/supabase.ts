import { createClient } from '@supabase/supabase-js';

const supabaseUrl = 'https://wuiqyndgcizeweetaczk.supabase.co';

const supabasePublishableKey = 'sb_publishable_kZtXQ93QS23J8bk5vgk9vA_HrZ9r6l6';

export const supabase = createClient(
  supabaseUrl,
  supabasePublishableKey
);