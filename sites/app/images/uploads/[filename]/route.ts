import { env } from 'cloudflare:workers';
import { NextResponse } from 'next/server';

import { getPublicImageUploadPath } from '@/lib/server/image-upload';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(
  _request: Request,
  props: { params: Promise<{ filename: string }> },
) {
  const { filename } = await props.params;
  const filePath = getPublicImageUploadPath(filename);
  if (!filePath) {
    return NextResponse.json({ error: 'Not found' }, { status: 404 });
  }

  try {
    if (!/^(?:profile|avatar|cover|project|article|post)-[a-f0-9-]{36}\.png$/.test(filename)) return new NextResponse(null,{status:404});
    const object = await env.BUCKET?.get('public-images/' + filename);
    if (!object || object.customMetadata?.scope !== 'public-image-v1' || object.httpMetadata?.contentType !== 'image/png') {
      return new NextResponse(null, {status:404});
    }
    return new NextResponse(object.body as unknown as ReadableStream<Uint8Array>, {
      headers: {
        'Content-Type': 'image/png',
        'Cache-Control': 'public, max-age=31536000, immutable',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  } catch {
    return NextResponse.json({ error: 'Not found' }, { status: 404 });
  }
}
