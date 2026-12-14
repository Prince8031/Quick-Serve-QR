/**
 * QUICK SERVE QR — Google Apps Script V8 Backend
 * Module 12: Google Drive Image Upload & Retrieval
 */

function qsGetOrCreateRestaurantDriveFolder_(restaurantId) {
  const rootName = 'QuickServeQR_Uploads';
  let rootFolder;
  const savedRootId = qsGetProp_('DRIVE_FOLDER_ID');
  if (savedRootId) {
    try {
      rootFolder = DriveApp.getFolderById(savedRootId);
    } catch (e) {
      rootFolder = null;
    }
  }
  if (!rootFolder) {
    const it = DriveApp.getFoldersByName(rootName);
    rootFolder = it.hasNext() ? it.next() : DriveApp.createFolder(rootName);
    qsSetProp_('DRIVE_FOLDER_ID', rootFolder.getId());
  }

  const subName = 'restaurant_' + String(restaurantId).replace(/[^a-zA-Z0-9_-]/g, '');
  const subIt = rootFolder.getFoldersByName(subName);
  return subIt.hasNext() ? subIt.next() : rootFolder.createFolder(subName);
}

/**
 * Uploads a base64-encoded image to the restaurant's isolated Google Drive folder.
 * Enforces strict MIME allowlist and 3MB size limit.
 */
function qsHandleUploadDriveImage_(ctx, payload) {
  qsRequireRoles_(ctx, [QS_ROLES.OWNER, QS_ROLES.MANAGER]);
  const allowedMimes = ['image/jpeg', 'image/png', 'image/webp'];
  const mimeType = qsRequireString_(payload.mimeType, 'MIME type', 5, 40).toLowerCase();
  if (allowedMimes.indexOf(mimeType) === -1) {
    throw { code: 'VALIDATION_ERROR', message: 'Only JPEG, PNG, and WebP images are permitted.' };
  }

  const rawBase64 = String(payload.base64Data || '').replace(/^data:image\/[a-zA-Z0-9+.-]+;base64,/, '');
  if (!rawBase64 || rawBase64.length < 32) {
    throw { code: 'VALIDATION_ERROR', message: 'Image payload is empty or invalid.' };
  }

  const decodedBytes = Utilities.base64Decode(rawBase64);
  if (decodedBytes.length > QS_MAX_UPLOAD_BYTES) {
    throw { code: 'VALIDATION_ERROR', message: 'Image exceeds 3 MB upload limit.' };
  }

  const ext = mimeType === 'image/png' ? 'png' : mimeType === 'image/webp' ? 'webp' : 'jpg';
  const safeBase = String(payload.fileName || 'menu-item')
    .replace(/\.[^/.]+$/, '')
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .slice(0, 40);
  const finalName = safeBase + '_' + Date.now() + '.' + ext;

  const folder = qsGetOrCreateRestaurantDriveFolder_(ctx.restaurantId);
  const blob = Utilities.newBlob(decodedBytes, mimeType, finalName);
  const file = folder.createFile(blob);
  file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);

  const fileId = file.getId();
  const viewUrl = 'https://lh3.googleusercontent.com/d/' + fileId + '=w1000';
  const thumbnailUrl = 'https://drive.google.com/thumbnail?id=' + fileId + '&sz=w600';

  qsLogAudit_(ctx.restaurantId, ctx.userId, ctx.role, 'DRIVE_IMAGE_UPLOADED', 'DriveFile', fileId,
    'Uploaded menu image ' + finalName, { mimeType: mimeType, bytes: decodedBytes.length });

  return {
    fileId: fileId,
    fileName: finalName,
    mimeType: mimeType,
    sizeBytes: decodedBytes.length,
    viewUrl: viewUrl,
    thumbnailUrl: thumbnailUrl,
  };
}

function qsHandleListDriveImages_(ctx) {
  qsRequireRoles_(ctx, [QS_ROLES.OWNER, QS_ROLES.MANAGER]);
  const folder = qsGetOrCreateRestaurantDriveFolder_(ctx.restaurantId);
  const files = folder.getFiles();
  const list = [];
  while (files.hasNext()) {
    const f = files.next();
    if (f.isTrashed()) continue;
    const id = f.getId();
    list.push({
      fileId: id,
      fileName: f.getName(),
      mimeType: f.getMimeType(),
      sizeBytes: f.getSize(),
      viewUrl: 'https://lh3.googleusercontent.com/d/' + id + '=w1000',
      thumbnailUrl: 'https://drive.google.com/thumbnail?id=' + id + '&sz=w600',
      createdAt: f.getDateCreated().toISOString(),
    });
  }
  return list;
}

function qsHandleDeleteDriveImage_(ctx, payload) {
  qsRequireRoles_(ctx, [QS_ROLES.OWNER, QS_ROLES.MANAGER]);
  const fileId = qsRequireString_(payload.fileId, 'Drive file ID', 10, 120);
  const folder = qsGetOrCreateRestaurantDriveFolder_(ctx.restaurantId);

  // Verify the file belongs to this restaurant's folder before trashing
  const file = DriveApp.getFileById(fileId);
  const parents = file.getParents();
  let belongsToRestaurant = false;
  while (parents.hasNext()) {
    if (parents.next().getId() === folder.getId()) {
      belongsToRestaurant = true;
      break;
    }
  }
  if (!belongsToRestaurant) {
    throw { code: 'FORBIDDEN', message: 'Cannot delete a Drive image outside your restaurant folder.' };
  }

  file.setTrashed(true);
  qsLogAudit_(ctx.restaurantId, ctx.userId, ctx.role, 'DRIVE_IMAGE_DELETED', 'DriveFile', fileId,
    'Trashed menu image ' + file.getName(), {});
  return { deleted: true, fileId: fileId };
}
