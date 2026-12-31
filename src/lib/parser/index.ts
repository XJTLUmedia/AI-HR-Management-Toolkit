import { parsePdf } from "./pdf";
import { parseDocx } from "./docx";
import { parseText } from "./text";
import { parseMarkdown } from "./markdown";
import { parseUrl } from "./url";

export type FileType = "pdf" | "docx" | "txt" | "md" | "url";

export async function parseResume(
  content: string,
  fileType: FileType
): Promise<{ text: string; pageCount?: number }> {
  if (fileType === "url") {
    return parseUrl(content);
  }

  // Match the web uploader's 10 MiB limit on the MCP/file parser path too.
  const maxBytes = 10 * 1024 * 1024;
  if (content.length > Math.ceil(maxBytes / 3) * 4) {
    throw new Error("Resume file must be under 10 MB.");
  }
  const buffer = Buffer.from(content, "base64");
  if (buffer.length > maxBytes) throw new Error("Resume file must be under 10 MB.");

  switch (fileType) {
    case "pdf":
      return parsePdf(buffer);
    case "docx": {
      const result = await parseDocx(buffer);
      return { text: result.text };
    }
    case "txt":
      return parseText(buffer);
    case "md":
      return parseMarkdown(buffer);
    default:
      throw new Error(`Unsupported file type: ${fileType}`);
  }
}
