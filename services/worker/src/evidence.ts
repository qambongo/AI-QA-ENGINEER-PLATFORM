import { readFile } from "node:fs/promises";
import { db } from "./db.js";
import { config } from "./config.js";

/**
 * Evidence upload → Supabase Storage.
 * Path convention (matches storage RLS policy): <project_id>/<run_id>/<file>
 */

export async function uploadEvidence(
  projectId: string,
  runId: string,
  filename: string,
  data: Buffer,
  contentType: string
): Promise<string | null> {
  const path = `${projectId}/${runId}/${filename}`;
  const { error } = await db.storage.from(config.evidenceBucket).upload(path, data, {
    contentType,
    upsert: true,
  });
  if (error) {
    console.error(`[evidence] upload failed for ${path}: ${error.message}`);
    return null;
  }
  return path;
}

export async function uploadEvidenceFile(
  projectId: string,
  runId: string,
  filename: string,
  localPath: string,
  contentType: string
): Promise<string | null> {
  try {
    const data = await readFile(localPath);
    return await uploadEvidence(projectId, runId, filename, data, contentType);
  } catch (e) {
    console.error(`[evidence] could not read ${localPath}: ${(e as Error).message}`);
    return null;
  }
}
