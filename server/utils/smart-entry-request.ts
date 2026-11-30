import { getHeader, type H3Event } from "h3";
import prisma from "~~/server/lib/prisma";
import { getUserId } from "./common";

export class SmartEntryError extends Error {}

export async function requireSmartBook(event: H3Event, bookId: unknown) {
  if (typeof bookId !== "string" || !bookId || bookId.length > 128) {
    throw new SmartEntryError("请先选择账本");
  }
  const userId = await getUserId(event);
  const member = userId && await prisma.book.findFirst({
    where: { bookId, userId },
    select: { id: true },
  });
  if (!member) throw new SmartEntryError("你没有这个账本的访问权限");
  return { bookId, userId };
}

async function readLimitedBody(event: H3Event, maxBytes: number) {
  const tooLarge = () => new SmartEntryError("请求内容过大");
  if (Number(getHeader(event, "content-length")) > maxBytes) throw tooLarge();
  const chunks: Uint8Array<ArrayBuffer>[] = [];
  let size = 0;
  for await (const chunk of event.node.req.iterator({ destroyOnReturn: false })) {
    size += chunk.length;
    if (size > maxBytes) {
      event.node.req.resume();
      throw tooLarge();
    }
    chunks.push(chunk);
  }
  return new Uint8Array(Buffer.concat(chunks, size));
}

export async function readSmartForm(event: H3Event, maxBytes: number) {
  const contentType = getHeader(event, "content-type");
  if (!contentType?.startsWith("multipart/form-data;")) {
    throw new SmartEntryError("请上传支持的媒体文件");
  }
  const body = await readLimitedBody(event, maxBytes + 32 * 1024);
  return await new Response(body, { headers: { "Content-Type": contentType } }).formData();
}

export async function readSmartJson(event: H3Event) {
  const body = await readLimitedBody(event, 600 * 1024);
  try {
    const data = JSON.parse(new TextDecoder().decode(body));
    if (data && typeof data === "object" && !Array.isArray(data)) return data;
  } catch {}
  throw new SmartEntryError("请求格式有误，请重试");
}

export function smartEntryErrorMessage(err: unknown) {
  return err instanceof SmartEntryError ? err.message : "智能记账请求失败，请重试";
}
