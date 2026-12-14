require('dotenv').config();
require('./utils/testRunGuard').stripRemoteDatabaseUrlsInTests();
const { S3Client, PutObjectCommand, HeadObjectCommand, ListObjectsV2Command, DeleteObjectCommand } = require('@aws-sdk/client-s3');
const sharp = require('sharp');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');
let ffmpegPath = null;
try {
  ffmpegPath = require('ffmpeg-static');
} catch (_) {}

const R2_ACCOUNT_ID = process.env.R2_ACCOUNT_ID;
const R2_ACCESS_KEY_ID = process.env.R2_ACCESS_KEY_ID;
const R2_SECRET_ACCESS_KEY = process.env.R2_SECRET_ACCESS_KEY;
const R2_BUCKET_NAME = process.env.R2_BUCKET_NAME || 'athena-catalogo';
const R2_PUBLIC_URL = process.env.R2_PUBLIC_URL || 'https://pub-fd5d45a1dd144e14aa81b6a686385df9.r2.dev';

const isR2Configured = Boolean(R2_ACCOUNT_ID && R2_ACCESS_KEY_ID && R2_SECRET_ACCESS_KEY);

const ALLOWED_R2_FOLDERS = ['produtos', 'marcas', 'banners', 'blog', 'documentos', 'catalogos', 'uploads', 'videos', 'temp', 'athena_produtos', 'athena_marcas', 'athena_variacoes'];
const MAX_UPLOAD_SIZE_BYTES = 25 * 1024 * 1024; // 25 MB (imagens/PDF)
const MAX_VIDEO_SIZE_BYTES = 75 * 1024 * 1024; // 75 MB (vídeos MP4/WebM/MOV)

let r2Client = null;
if (isR2Configured) {
  r2Client = new S3Client({
    region: 'auto',
    endpoint: `https://${R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,
    credentials: {
      accessKeyId: R2_ACCESS_KEY_ID,
      secretAccessKey: R2_SECRET_ACCESS_KEY,
    },
  });
}

// In-memory cache for listing bucket objects to optimize performance and responsiveness
let r2ObjectsCache = {
  items: null,
  lastFetched: 0,
  ttlMs: 600000 // 10 minutes TTL (auto-invalidated on upload or delete)
};

function invalidateR2Cache() {
  r2ObjectsCache.items = null;
  r2ObjectsCache.lastFetched = 0;
}

function optimizeVideoWithFfmpeg(buffer, inputExt = 'mp4') {
  return new Promise((resolve, reject) => {
    if (!ffmpegPath || !fs.existsSync(ffmpegPath)) {
      return reject(new Error('ffmpeg-static não disponível'));
    }
    const uid = crypto.randomBytes(6).toString('hex');
    const inPath = path.join(os.tmpdir(), `r2_vid_in_${uid}.${inputExt}`);
    const outPath = path.join(os.tmpdir(), `r2_vid_out_${uid}.mp4`);

    fs.writeFileSync(inPath, buffer);
    const args = [
      '-y',
      '-i', inPath,
      '-vf', "scale='min(1280,iw)':-2",
      '-c:v', 'libx264',
      '-preset', 'veryfast',
      '-crf', '28',
      '-pix_fmt', 'yuv420p',
      '-movflags', '+faststart',
      '-c:a', 'aac',
      '-b:a', '96k',
      outPath,
    ];

    execFile(ffmpegPath, args, { timeout: 120000 }, (err) => {
      try {
        if (err || !fs.existsSync(outPath)) {
          return reject(err || new Error('Falha ao gerar vídeo otimizado'));
        }
        const outBuf = fs.readFileSync(outPath);
        resolve(outBuf);
      } finally {
        try { fs.unlinkSync(inPath); } catch (_) {}
        try { fs.unlinkSync(outPath); } catch (_) {}
      }
    });
  });
}

/**
 * Uploads a file (base64 string or Buffer) to Cloudflare R2.
 * Automatically validates magic bytes, prevents path traversal, and converts images to WebP.
 */
async function uploadToR2({ file, folder = 'produtos', filename = null }) {
  if (!isR2Configured || !r2Client) {
    throw new Error('Cloudflare R2 não está configurado com as credenciais necessárias.');
  }

  let buffer;
  let mimeType = 'image/jpeg';
  let isPdf = false;
  let videoMeta = null;

  if (Buffer.isBuffer(file)) {
    buffer = file;
  } else if (typeof file === 'string') {
    if (file.startsWith('data:')) {
      const matches = file.match(/^data:([^;,]+)(?:;[^,]*)?;base64,(.+)$/);
      if (matches) {
        mimeType = matches[1].toLowerCase();
        buffer = Buffer.from(matches[2], 'base64');
      } else {
        buffer = Buffer.from(file, 'base64');
      }
    } else {
      buffer = Buffer.from(file, 'base64');
    }
  } else {
    throw new Error('Formato de arquivo inválido para upload.');
  }

  // Detecta vídeo por MIME ou extensão
  const lowerName = (filename || '').toLowerCase();
  const looksLikeVideo = mimeType.startsWith('video/') || /\.(mp4|m4v|webm|mov)$/.test(lowerName);

  // 1. Limite de tamanho de arquivo
  const maxBytes = looksLikeVideo ? MAX_VIDEO_SIZE_BYTES : MAX_UPLOAD_SIZE_BYTES;
  if (buffer.length > maxBytes) {
    throw new Error(`O arquivo excede o limite máximo permitido de ${looksLikeVideo ? '75 MB' : '25 MB'}.`);
  }

  // 2. Higienização e Validação Estrita de Pasta (Anti-Path Traversal)
  const safeFolder = String(folder || 'produtos')
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, '')
    .slice(0, 32);
  const finalFolder = ALLOWED_R2_FOLDERS.includes(safeFolder) ? safeFolder : 'produtos';

  // 3. Validação de Tipo de Arquivo e Magic Bytes
  if (mimeType.includes('pdf') || lowerName.endsWith('.pdf')) {
    // Valida magic bytes de PDF (%PDF-)
    if (buffer.length < 5 || buffer.subarray(0, 5).toString('ascii') !== '%PDF-') {
      throw new Error('Arquivo PDF corrompido ou com cabeçalho inválido.');
    }
    isPdf = true;
  } else if (looksLikeVideo) {
    if (buffer.length < 12) {
      throw new Error('Arquivo de vídeo inválido ou corrompido.');
    }
    const headerHex = buffer.subarray(0, 4).toString('hex');
    const boxType = buffer.subarray(4, 8).toString('ascii');
    if (headerHex === '1a45dfa3') {
      videoMeta = { ext: 'webm', contentType: 'video/webm' };
    } else if (['ftyp', 'moov', 'wide', 'free', 'mdat'].includes(boxType)) {
      const isMov = mimeType === 'video/quicktime' || lowerName.endsWith('.mov');
      videoMeta = {
        ext: isMov ? 'mov' : 'mp4',
        contentType: isMov ? 'video/quicktime' : 'video/mp4',
      };
    } else {
      throw new Error('Formato de vídeo não suportado. Envie MP4, WebM ou MOV.');
    }
  }

  let finalBuffer = buffer;
  // PDF enviado como Buffer chega com o mimeType padrão (image/jpeg); força o tipo correto
  let finalContentType = isPdf ? 'application/pdf' : videoMeta ? videoMeta.contentType : mimeType;
  let extension = isPdf ? 'pdf' : videoMeta ? videoMeta.ext : 'webp';

  // 4. Se for imagem, processa e converte com o Sharp (descarta vetores maliciosos/XSS embutidos)
  if (!isPdf && !videoMeta) {
    const originalSizeKb = (buffer.length / 1024).toFixed(1);
    try {
      console.log(`[Sharp Engine] Processando imagem (${originalSizeKb} KB)... Convertendo para WebP (máx. 2560x2560px)...`);
      finalBuffer = await sharp(buffer)
        .resize(2560, 2560, {
          fit: 'inside',
          withoutEnlargement: true
        })
        .webp({ quality: 86, effort: 4 })
        .toBuffer();
      finalContentType = 'image/webp';
      const newSizeKb = (finalBuffer.length / 1024).toFixed(1);
      const reduction = (((buffer.length - finalBuffer.length) / buffer.length) * 100).toFixed(1);
      console.log(`[Sharp Engine] Sucesso: ${originalSizeKb} KB -> ${newSizeKb} KB (Economia de ${reduction}% em WebP)`);
    } catch (sharpError) {
      console.error('[Sharp Engine] Arquivo de imagem inválido ou malicioso rejeitado:', sharpError.message);
      throw new Error('O arquivo enviado não é uma imagem válida suportada.');
    }
  } else if (videoMeta) {
    const origMb = (buffer.length / (1024 * 1024)).toFixed(2);
    try {
      console.log(`[FFmpeg Engine] Comprimindo vídeo ${videoMeta.ext.toUpperCase()} (${origMb} MB) para MP4 H.264 web...`);
      const optimized = await optimizeVideoWithFfmpeg(buffer, videoMeta.ext);
      if (optimized && optimized.length > 0 && optimized.length < buffer.length) {
        finalBuffer = optimized;
        finalContentType = 'video/mp4';
        extension = 'mp4';
        const newMb = (finalBuffer.length / (1024 * 1024)).toFixed(2);
        const savedPct = (((buffer.length - finalBuffer.length) / buffer.length) * 100).toFixed(1);
        console.log(`[FFmpeg Engine] Sucesso: ${origMb} MB -> ${newMb} MB (Economia de ${savedPct}% em MP4 H.264)`);
      } else {
        console.log(`[FFmpeg Engine] Vídeo original já está otimizado (${origMb} MB); mantendo original.`);
      }
    } catch (ffErr) {
      console.warn(`[FFmpeg Engine] Fallback para vídeo original (${origMb} MB):`, ffErr.message);
    }
  } else {
    console.log(`[Storage] Processando documento PDF seguro (${(buffer.length / 1024).toFixed(1)} KB)...`);
  }

  // 5. Gera chave segura sem caracteres de escape
  const randomHash = crypto.randomBytes(6).toString('hex');
  const baseName = filename
    ? String(filename).replace(/\.[^/.]+$/, '').toLowerCase().replace(/[^a-z0-9-_]/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '').slice(0, 80)
    : `item-${Date.now()}`;
  const key = `${finalFolder}/${baseName}-${randomHash}.${extension}`;

  // 6. Envio para o Cloudflare R2 com cabeçalhos de segurança estritos
  await r2Client.send(new PutObjectCommand({
    Bucket: R2_BUCKET_NAME,
    Key: key,
    Body: finalBuffer,
    ContentType: finalContentType,
    CacheControl: 'public, max-age=31536000, immutable',
    Metadata: {
      'x-content-type-options': 'nosniff'
    }
  }));

  const publicUrl = `${R2_PUBLIC_URL.replace(/\/$/, '')}/${key}`;

  // Invalida o cache local da biblioteca
  invalidateR2Cache();

  return {
    url: publicUrl,
    key,
    format: extension,
    bytes: finalBuffer.length,
    isR2: true
  };
}

/**
 * Exclui com segurança um arquivo do Cloudflare R2 validando o prefixo da chave.
 */
async function deleteFromR2(urlOrKey) {
  if (!isR2Configured || !r2Client || !urlOrKey) return false;
  try {
    let key = urlOrKey;
    if (typeof urlOrKey === 'string' && (urlOrKey.startsWith('http://') || urlOrKey.startsWith('https://'))) {
      try {
        const urlObj = new URL(urlOrKey);
        key = urlObj.pathname.replace(/^\//, '');
      } catch (e) {
        key = urlOrKey;
      }
    }

    if (!key || typeof key !== 'string') return false;

    // Defesa estrita contra Path Traversal
    const cleanKey = decodeURIComponent(key).trim();
    if (cleanKey.includes('..') || cleanKey.startsWith('/') || cleanKey.includes('\\')) {
      console.warn('[Cloudflare R2] Tentativa de exclusão com path traversal rejeitada:', cleanKey);
      return false;
    }

    // Permite exclusão apenas em pastas autorizadas
    const isAllowedPrefix = ALLOWED_R2_FOLDERS.some(f => cleanKey.startsWith(`${f}/`));
    if (!isAllowedPrefix) {
      console.warn('[Cloudflare R2] Tentativa de exclusão fora das pastas autorizadas:', cleanKey);
      return false;
    }

    await r2Client.send(new DeleteObjectCommand({
      Bucket: R2_BUCKET_NAME,
      Key: cleanKey,
    }));

    // Invalida cache da biblioteca
    invalidateR2Cache();

    console.log(`[Cloudflare R2] Objeto excluído com segurança: ${cleanKey}`);
    return true;
  } catch (err) {
    console.warn(`[Cloudflare R2] Falha ao excluir objeto ${urlOrKey}:`, err.message);
    return false;
  }
}

/**
 * Lists image media from Cloudflare R2 bucket with fast in-memory caching, search, and pagination.
 */
async function listR2Objects({ page = 1, limit = 36, search = '', folder = '' } = {}) {
  if (!isR2Configured || !r2Client) {
    return { items: [], total: 0, page: 1, totalPages: 0, hasMore: false };
  }

  const now = Date.now();
  let allItems = r2ObjectsCache.items;

  if (!allItems || now - r2ObjectsCache.lastFetched > r2ObjectsCache.ttlMs) {
    allItems = [];
    let continuationToken = undefined;

    try {
      do {
        const cmd = new ListObjectsV2Command({
          Bucket: R2_BUCKET_NAME,
          MaxKeys: 1000,
          ContinuationToken: continuationToken
        });
        const response = await r2Client.send(cmd);
        if (response.Contents && response.Contents.length > 0) {
          for (const item of response.Contents) {
            const lowerKey = item.Key.toLowerCase();
            const isImage = lowerKey.endsWith('.webp') ||
                            lowerKey.endsWith('.jpg') ||
                            lowerKey.endsWith('.jpeg') ||
                            lowerKey.endsWith('.png') ||
                            lowerKey.endsWith('.gif') ||
                            lowerKey.endsWith('.avif');
            const isVideo = lowerKey.endsWith('.mp4') ||
                            lowerKey.endsWith('.webm') ||
                            lowerKey.endsWith('.mov') ||
                            lowerKey.endsWith('.m4v');
            if (isImage || isVideo) {
              const parts = item.Key.split('/');
              const filename = parts[parts.length - 1];
              const itemFolder = parts.length > 1 ? parts[0] : '';
              allItems.push({
                key: item.Key,
                filename,
                folder: itemFolder,
                mediaType: isVideo ? 'video' : 'image',
                url: `${R2_PUBLIC_URL.replace(/\/$/, '')}/${item.Key}`,
                size: item.Size,
                lastModified: item.LastModified ? item.LastModified.toISOString() : new Date().toISOString()
              });
            }
          }
        }
        continuationToken = response.IsTruncated ? response.NextContinuationToken : undefined;
      } while (continuationToken);

      // Sort newest first
      allItems.sort((a, b) => new Date(b.lastModified).getTime() - new Date(a.lastModified).getTime());

      r2ObjectsCache.items = allItems;
      r2ObjectsCache.lastFetched = now;
    } catch (err) {
      console.error('[Cloudflare R2] Erro ao listar objetos:', err.message);
      if (r2ObjectsCache.items) {
        allItems = r2ObjectsCache.items;
      } else {
        return { items: [], total: 0, page: 1, totalPages: 0, hasMore: false };
      }
    }
  }

  let filtered = allItems;

  if (folder) {
    const fLower = folder.toLowerCase();
    filtered = filtered.filter(item => item.folder.toLowerCase() === fLower);
  }

  if (search && search.trim()) {
    const q = search.trim().toLowerCase();
    filtered = filtered.filter(item =>
      item.filename.toLowerCase().includes(q) ||
      item.key.toLowerCase().includes(q)
    );
  }

  const total = filtered.length;
  const pageNum = Math.max(1, parseInt(page, 10) || 1);
  const pageSize = Math.min(100, Math.max(6, parseInt(limit, 10) || 36));
  const totalPages = Math.ceil(total / pageSize);
  const startIndex = (pageNum - 1) * pageSize;
  const paginatedItems = filtered.slice(startIndex, startIndex + pageSize);
  const hasMore = startIndex + pageSize < total;

  return {
    items: paginatedItems,
    total,
    page: pageNum,
    limit: pageSize,
    totalPages,
    hasMore
  };
}

module.exports = {
  isR2Configured,
  r2Client,
  uploadToR2,
  deleteFromR2,
  listR2Objects,
  invalidateR2Cache,
  R2_BUCKET_NAME,
  R2_PUBLIC_URL,
  ALLOWED_R2_FOLDERS
};
