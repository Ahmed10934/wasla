// Accept only the specific file names produced by the verification form.
export function verificationPaths(row) {
  if (!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(row?.profile || '')) return null;
  const prefix = `${row.profile}/`;
  const match = row.audio_path?.startsWith(prefix) && /^voice-([0-9]{13})\.(webm|ogg|m4a)$/.exec(row.audio_path.slice(prefix.length));
  if (!match) return null;
  if (row.photo_path && row.photo_path !== `${prefix}photo-${match[1]}.jpg`) return null;
  return row.photo_path ? [row.audio_path, row.photo_path] : [row.audio_path];
}
