// ==========================================================================
// MYENGLISHLIB - UNSYNCED PROGRESS BACKUP (pure)
// Khi bị đăng xuất ngoài ý muốn (hết phiên, offline lúc đăng xuất) mà máy còn
// tiến độ CHƯA đẩy lên cloud (meta.dirty), localStorage sắp bị xoá sạch.
// Giữ một bản sao để lần đăng nhập SAU của đúng tài khoản đó gộp lại — không mất.
// Không import gì: chạy được trong Node thuần.
// ==========================================================================

export const BACKUP_KEY = 'myenglishlib_unsynced_backup';
export const BACKUP_TTL_MS = 30 * 24 * 60 * 60 * 1000; // quá 30 ngày thì bỏ

/**
 * Tạo bản sao lưu, hoặc null nếu không cần (không biết tài khoản, hoặc đã đồng bộ).
 * @param {{uid?: string|null, dirty?: boolean}} meta  meta của Sync engine
 * @param {object} snapshot  tiến độ hiện tại trên máy
 */
export function makeBackup(meta, snapshot, now = Date.now()) {
  if (!meta || !meta.uid || !meta.dirty || !snapshot || typeof snapshot !== 'object') return null;
  return { v: 1, uid: String(meta.uid), at: now, snapshot };
}

/**
 * Đọc chuỗi đã lưu; trả về snapshot nếu thuộc `uid` và chưa quá hạn, ngược lại null.
 * Không bao giờ throw.
 */
export function readBackup(raw, uid, now = Date.now()) {
  if (!raw || !uid) return null;
  try {
    const b = typeof raw === 'string' ? JSON.parse(raw) : raw;
    if (!b || b.v !== 1 || b.uid !== String(uid)) return null;
    if (!Number.isFinite(b.at) || now - b.at > BACKUP_TTL_MS || b.at > now + 60000) return null;
    if (!b.snapshot || typeof b.snapshot !== 'object') return null;
    return b.snapshot;
  } catch {
    return null;
  }
}

/** Bản sao lưu đã hết hạn hoặc hỏng → nên xoá. */
export function isBackupStale(raw, now = Date.now()) {
  if (!raw) return false;
  try {
    const b = typeof raw === 'string' ? JSON.parse(raw) : raw;
    return !b || b.v !== 1 || !Number.isFinite(b.at) || now - b.at > BACKUP_TTL_MS;
  } catch {
    return true;
  }
}
