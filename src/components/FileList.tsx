import { Paperclip } from "@phosphor-icons/react/dist/ssr";

export type FileChip = { id: string; originalName: string; sizeBytes: number };

function size(bytes: number) {
  return bytes >= 1024 * 1024 ? `${(bytes / (1024 * 1024)).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

/** Private attachments. Links go through the access-checked download route, never a public URL. */
export function FileList({ files, label = "Attachments" }: { files: FileChip[]; label?: string }) {
  if (!files.length) return null;
  return <ul className="file-list" aria-label={label}>{files.map((file) => <li key={file.id}><a className="file-chip" href={`/api/files/${file.id}`} target="_blank" rel="noreferrer"><Paperclip size={13} aria-hidden="true" /><span>{file.originalName}</span><small>{size(file.sizeBytes)}</small></a></li>)}</ul>;
}

export { FileInput } from "./FileInput";
