// Datasets bound to tabular sources.
import { get, post, patch, del } from "../client";
import type { ListQuery, Page } from "../types";

export interface DatasetField {
  key: string;
  label: string;
  kind: "dimension" | "metric";
}

export type DatasetFileFormat = "csv" | "excel" | "parquet";
export type DatasetStorageProvider = "s3" | "r2" | "minio";

/**
 * PLAN_12 D0.3 — a file in Google Drive, read through a `google_drive`
 * connector. Like the two file kinds it carries no credential: the connector
 * holds the service-account key and the source names the connector by id.
 * `format` is optional because a native Google Sheet has no file format, and a
 * file stored in Drive already declares its own.
 */
export interface DriveFile {
  id: string;
  name: string;
  mimeType: string;
  sizeBytes: number;
  modifiedTime: string | null;
  /** true = a native Google Sheet, read tab by tab rather than downloaded */
  isSheet: boolean;
}

export type DatasetSource =
  | { kind: "connection"; sourceId: string; query: string }
  | {
      kind: "file";
      uploadRef: string;
      filename: string;
      format: DatasetFileFormat;
      sheet?: string;
      delimiter?: string;
    }
  | {
      kind: "object_storage";
      provider: DatasetStorageProvider;
      uri: string;
      format: DatasetFileFormat;
      sheet?: string;
      delimiter?: string;
    }
  | {
      kind: "google_drive";
      connectorId: string;
      fileId: string;
      fileName: string;
      mimeType?: string;
      format?: DatasetFileFormat;
      /** the tab of a Google Sheet, or the sheet of an .xlsx stored in Drive */
      sheet?: string;
      /** A1 notation within the tab, for a table that does not start at A1 */
      range?: string;
      delimiter?: string;
    };

export interface Dataset {
  id: string;
  workspaceId: string;
  label: string;
  /** Kept for connection-backed rows created before file/storage datasets. */
  sourceId?: string;
  query: string;
  source?: DatasetSource;
  fields: DatasetField[];
  cache: { ttlSeconds: number } | null;
  refreshedAt: string | null;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface CreateDatasetInput {
  label: string;
  sourceId?: string;
  query?: string;
  source?: DatasetSource;
  fields?: DatasetField[];
  cache?: { ttlSeconds: number } | null;
}

export type UpdateDatasetInput = Partial<CreateDatasetInput>;

export interface DatasetResult {
  // The server derives these from the result columns when the dataset declares
  // none — which is what makes a preview enough to author a dataset's fields.
  fields: DatasetField[];
  rows: unknown[];
  elapsedMs?: number;
  fromCache?: boolean;
}

export interface DatasetUploadResult {
  uploadRef: string;
  filename: string;
  sizeBytes: number;
  format: DatasetFileFormat;
  fields?: DatasetField[];
  rows?: unknown[];
}

export const datasets = {
  list: (query?: ListQuery) => get<Page<Dataset>>("/datasets", { query }),
  get: (id: string) => get<Dataset>(`/datasets/${id}`),
  create: (body: CreateDatasetInput) => post<Dataset>("/datasets", { body }),
  update: (id: string, body: UpdateDatasetInput) => patch<Dataset>(`/datasets/${id}`, { body }),
  remove: (id: string) => del<void>(`/datasets/${id}`),
  upload: (file: FormData) => post<DatasetUploadResult>("/datasets/uploads", { body: file }),
  preview: (body: {
    sourceId?: string;
    query?: string;
    source?: DatasetSource;
    variables?: Record<string, unknown>;
  }) =>
    post<DatasetResult>("/datasets/preview", { body }),
  run: (id: string, body?: { variables?: Record<string, unknown> }) =>
    post<DatasetResult>(`/datasets/${id}/run`, { body: body ?? {} }),
  driveFiles: (query: { connectorId: string; search?: string; folderId?: string; pageToken?: string; limit?: number }) =>
    get<{ items: DriveFile[]; nextPageToken: string | null }>("/datasets/google-drive/files", { query }),
  driveSheets: (query: { connectorId: string; fileId: string }) =>
    get<{ items: string[] }>("/datasets/google-drive/sheets", { query }),
};
