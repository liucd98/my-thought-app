import { ChatImage } from './types';

const MAX_DIMENSION = 1200;
const JPEG_QUALITY = 0.8;
const MAX_IMAGES_PER_MESSAGE = 4;

export const ACCEPTED_IMAGE_TYPES =
  'image/*,.jpg,.jpeg,.png,.webp,.gif,.bmp,.svg,.avif,.heic,.heif';

export { MAX_IMAGES_PER_MESSAGE };

function readFileAsDataUrl(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('无法读取图片内容'));
      }
    };
    reader.onerror = () => reject(new Error('图片读取失败'));
    reader.readAsDataURL(file);
  });
}

function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('无法解码该图片格式'));
    img.src = src;
  });
}

export async function processImageFile(file: File): Promise<ChatImage> {
  const isImageMime = file.type.startsWith('image/');
  const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
  const knownImageExts = new Set([
    'jpg',
    'jpeg',
    'png',
    'webp',
    'gif',
    'bmp',
    'svg',
    'avif',
    'heic',
    'heif',
    'ico',
    'jfif',
  ]);

  if (!isImageMime && !knownImageExts.has(ext)) {
    throw new Error(`不支持的文件格式：${file.name || '未知文件'}`);
  }

  const rawDataUrl = await readFileAsDataUrl(file);

  try {
    const img = await loadImageElement(rawDataUrl);
    const naturalW = img.naturalWidth || img.width || 800;
    const naturalH = img.naturalHeight || img.height || 600;

    let targetW = naturalW;
    let targetH = naturalH;
    const longest = Math.max(naturalW, naturalH);
    if (longest > MAX_DIMENSION) {
      const scale = MAX_DIMENSION / longest;
      targetW = Math.max(1, Math.round(naturalW * scale));
      targetH = Math.max(1, Math.round(naturalH * scale));
    }

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('浏览器画布初始化失败');
    }

    // Fill crisp white background for transparent PNG/SVG before JPEG export
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, targetW, targetH);
    ctx.drawImage(img, 0, 0, targetW, targetH);

    const compressedDataUrl = canvas.toDataURL('image/jpeg', JPEG_QUALITY);
    return {
      id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
      dataUrl: compressedDataUrl,
      mimeType: 'image/jpeg',
      name: file.name || 'image.jpg',
      width: targetW,
      height: targetH,
    };
  } catch {
    // Fallback for natively supported standard formats under 1.5MB if canvas fails
    const safeMimes = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);
    if (safeMimes.has(file.type) && file.size <= 1.5 * 1024 * 1024) {
      return {
        id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
        dataUrl: rawDataUrl,
        mimeType: file.type,
        name: file.name || 'image',
      };
    }

    if (ext === 'heic' || ext === 'heif' || file.type.includes('heic') || file.type.includes('heif')) {
      throw new Error('当前浏览器无法直接解码 HEIC 图片，建议在相册中选择兼容性格式或转换为 JPG/PNG 后上传。');
    }

    throw new Error(`无法解析图片“${file.name}”，请尝试 JPG、PNG、WebP 或 GIF 格式。`);
  }
}

export function extractBase64Payload(image: ChatImage): { mimeType: string; data: string } | null {
  const match = image.dataUrl.match(/^data:([^;]+);base64,(.+)$/);
  if (!match) return null;
  return {
    mimeType: match[1] || image.mimeType || 'image/jpeg',
    data: match[2],
  };
}
