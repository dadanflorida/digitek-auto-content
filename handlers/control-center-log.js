import { createClient } from '@supabase/supabase-js';

export async function writeControlCenterLog({
  action,
  module,
  description,
  actor = 'admin',
  metadata = {}
}) {
  try {
    const supabase = createClient(
      process.env.SUPABASE_URL,
      process.env.SUPABASE_SERVICE_ROLE_KEY
    );

    const { error } = await supabase
      .from('cc_logs')
      .insert([{
        action,
        module,
        description: description || null,
        actor,
        metadata
      }]);

    if (error) {
      console.error('CC LOG WRITE ERROR:', error);
      return false;
    }

    return true;

  } catch (error) {
    console.error('CC LOG SYSTEM ERROR:', error);
    return false;
  }
}
