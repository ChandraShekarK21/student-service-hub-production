const { createClient } = require('@supabase/supabase-js');

const supabase = createClient(
  process.env.SUPABASE_URL,
  process.env.SUPABASE_SECRET_KEY,
  {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false
    }
  }
);

const bucket = supabase.storage.from(
  process.env.SUPABASE_BUCKET
);

const uploadFile = async (objectPath, buffer, mimeType) => {
  const { data, error } = await bucket.upload(
    objectPath,
    buffer,
    {
      contentType: mimeType,
      upsert: false
    }
  );

  if (error) throw error;

  return data.path;
};

const downloadFile = async (objectPath) => {
  const { data, error } = await bucket.download(objectPath);

  if (error) throw error;

  return {
    buffer: Buffer.from(await data.arrayBuffer()),
    contentType: data.type
  };
};

const deleteFile = async (objectPath) => {
  const { error } = await bucket.remove([objectPath]);

  if (error) throw error;
};

module.exports = {
  uploadFile,
  downloadFile,
  deleteFile
};