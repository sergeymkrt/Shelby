/**
 * Файловое хранилище S3 (Railway Bucket или любой S3-совместимый сервис), как utils/storage.py старого бота.
 *
 * Бакет приватный: файлы показываются через подписанные ссылки, они живут не дольше 7 дней
 * (ограничение подписи SigV4), поэтому ссылку создают заново каждый раз, когда файл показывается.
 *
 * Переменные окружения те же, что у старого бота (первая непустая):
 *   S3_ENDPOINT | ENDPOINT | AWS_ENDPOINT_URL_S3 | AWS_ENDPOINT_URL
 *   S3_BUCKET | BUCKET
 *   S3_ACCESS_KEY_ID | ACCESS_KEY_ID | AWS_ACCESS_KEY_ID
 *   S3_SECRET_ACCESS_KEY | SECRET_ACCESS_KEY | AWS_SECRET_ACCESS_KEY
 *   S3_REGION | REGION | AWS_REGION | AWS_DEFAULT_REGION (по умолчанию auto)
 *   S3_ADDRESSING_STYLE: virtual (по умолчанию) или path
 * Если обязательного чего-то нет, хранилище выключено (fromEnv вернёт null).
 */
import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadBucketCommand,
  ListObjectsV2Command,
  PutBucketCorsCommand,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";

export const MAX_PRESIGN_SECONDS = 7 * 24 * 3600;

type Env = Record<string, string | undefined>;

function firstEnv(env: Env, ...names: string[]): string | null {
  for (const name of names) {
    const value = (env[name] ?? "").trim();
    if (value) return value;
  }
  return null;
}

export interface StorageConfig {
  endpoint: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
  region: string;
  addressingStyle: "virtual" | "path";
}

export function storageConfigFromEnv(env: Env = process.env): StorageConfig | null {
  const endpoint = firstEnv(env, "S3_ENDPOINT", "ENDPOINT", "AWS_ENDPOINT_URL_S3", "AWS_ENDPOINT_URL");
  const bucket = firstEnv(env, "S3_BUCKET", "BUCKET");
  const accessKeyId = firstEnv(env, "S3_ACCESS_KEY_ID", "ACCESS_KEY_ID", "AWS_ACCESS_KEY_ID");
  const secretAccessKey = firstEnv(env, "S3_SECRET_ACCESS_KEY", "SECRET_ACCESS_KEY", "AWS_SECRET_ACCESS_KEY");
  if (!endpoint || !bucket || !accessKeyId || !secretAccessKey) return null;
  const style = (firstEnv(env, "S3_ADDRESSING_STYLE") ?? "virtual").toLowerCase();
  return {
    endpoint,
    bucket,
    accessKeyId,
    secretAccessKey,
    region: firstEnv(env, "S3_REGION", "REGION", "AWS_REGION", "AWS_DEFAULT_REGION") ?? "auto",
    addressingStyle: style === "path" ? "path" : "virtual",
  };
}

export interface StoredObject {
  key: string;
  size: number;
  modified: Date;
}

export class Storage {
  readonly bucket: string;
  private readonly client: S3Client;

  constructor(readonly config: StorageConfig) {
    this.bucket = config.bucket;
    this.client = new S3Client({
      endpoint: config.endpoint,
      region: config.region,
      forcePathStyle: config.addressingStyle === "path",
      credentials: { accessKeyId: config.accessKeyId, secretAccessKey: config.secretAccessKey },
      maxAttempts: 3,
      requestHandler: { connectionTimeout: 5_000, requestTimeout: 20_000 },
    });
  }

  /** Хранилище из переменных окружения или null, если оно не настроено или не создаётся. */
  static fromEnv(env: Env = process.env, onError?: (error: unknown) => void): Storage | null {
    const config = storageConfigFromEnv(env);
    if (!config) return null;
    try {
      return new Storage(config);
    } catch (error) {
      onError?.(error);
      return null;
    }
  }

  /** «bucket @ endpoint» для логов и /бот. */
  get label(): string {
    return `${this.bucket} @ ${this.config.endpoint.replace(/^https:\/\//, "")}`;
  }

  async upload(key: string, data: Uint8Array, contentType: string): Promise<void> {
    await this.client.send(
      new PutObjectCommand({ Bucket: this.bucket, Key: key, Body: data, ContentType: contentType }),
    );
  }

  async delete(key: string): Promise<void> {
    await this.client.send(new DeleteObjectCommand({ Bucket: this.bucket, Key: key }));
  }

  /** Файлы с префиксом по возрастанию ключа. */
  async list(prefix: string): Promise<StoredObject[]> {
    const items: StoredObject[] = [];
    let token: string | undefined;
    do {
      const page = await this.client.send(
        new ListObjectsV2Command({ Bucket: this.bucket, Prefix: prefix, ContinuationToken: token }),
      );
      for (const object of page.Contents ?? []) {
        items.push({
          key: object.Key!,
          size: object.Size ?? 0,
          modified: object.LastModified ?? new Date(0),
        });
      }
      token = page.IsTruncated ? page.NextContinuationToken : undefined;
    } while (token);
    return items.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  }

  /**
   * Подписанная ссылка на файл (не дольше 7 дней). Считается локально, без запроса к хранилищу.
   * downloadName — браузер скачает файл под этим именем, а не откроет.
   */
  async url(key: string, expires = MAX_PRESIGN_SECONDS, downloadName?: string): Promise<string> {
    const disposition = downloadName
      ? `attachment; filename*=UTF-8''${encodeURIComponent(downloadName)}`
      : undefined;
    return getSignedUrl(
      this.client,
      new GetObjectCommand({ Bucket: this.bucket, Key: key, ResponseContentDisposition: disposition }),
      { expiresIn: Math.min(Math.floor(expires), MAX_PRESIGN_SECONDS) },
    );
  }

  /**
   * Подписанная ссылка на загрузку файла из браузера (PUT). Тип и размер входят в подпись: другой файл
   * по этой ссылке не загрузить. Бакету нужен CORS для адреса сайта (docs/deploy.md).
   */
  async uploadUrl(key: string, contentType: string, size: number, expires = 900): Promise<string> {
    return getSignedUrl(
      this.client,
      new PutObjectCommand({ Bucket: this.bucket, Key: key, ContentType: contentType, ContentLength: size }),
      { expiresIn: expires, signableHeaders: new Set(["content-type", "content-length"]) },
    );
  }

  /**
   * Разрешить браузеру с этих адресов грузить файлы по подписанным ссылкам (PUT) и показывать их (GET).
   * Одна настройка на бакет; заменяет прежнюю CORS-настройку.
   */
  async allowBrowserUploads(origins: readonly string[]): Promise<void> {
    await this.client.send(
      new PutBucketCorsCommand({
        Bucket: this.bucket,
        CORSConfiguration: {
          CORSRules: [
            {
              AllowedOrigins: [...origins],
              AllowedMethods: ["PUT", "GET"],
              AllowedHeaders: ["content-type"],
              MaxAgeSeconds: 3600,
            },
          ],
        },
      }),
    );
  }

  /** Проверка доступа к бакету (для /бот). Бросает исключение, если бакет недоступен. */
  async check(): Promise<void> {
    await this.client.send(new HeadBucketCommand({ Bucket: this.bucket }));
  }
}
