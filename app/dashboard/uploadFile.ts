import type { Id } from "@/convex/_generated/dataModel";

// Some browsers send no type for these, and Convex decides by type.
const BY_EXTENSION: Record<string, string> = {
  pdf: "application/pdf",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
  gif: "image/gif",
  heic: "image/heic",
  heif: "image/heif",
  doc: "application/msword",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
};

/** Send a file to storage. It is not saved until a mutation accepts the id this returns. */
export async function uploadFile(file: File, generateUploadUrl: () => Promise<string>): Promise<Id<"_storage">> {
  const type = file.type || BY_EXTENSION[file.name.split(".").pop()?.toLowerCase() ?? ""] || "application/octet-stream";
  const res = await fetch(await generateUploadUrl(), { method: "POST", headers: { "Content-Type": type }, body: file });
  if (!res.ok) throw new Error(`Upload failed (${res.status})`);
  return ((await res.json()) as { storageId: Id<"_storage"> }).storageId;
}
