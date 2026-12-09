import { BadRequestException, InternalServerErrorException, NotFoundException } from "@nestjs/common";
import { S3StorageAdapter } from "./s3-storage.adapter.js";

describe("S3StorageAdapter", () => {
  const origEnv = { ...process.env };

  afterEach(() => {
    process.env = { ...origEnv };
    jest.restoreAllMocks();
  });

  it("fails fast with InternalServerErrorException when S3 env vars are missing", async () => {
    delete process.env.STORAGE_BUCKET;
    delete process.env.STORAGE_ENDPOINT;
    delete process.env.STORAGE_ACCESS_KEY;
    delete process.env.STORAGE_SECRET_KEY;

    const adapter = new S3StorageAdapter();
    await expect(adapter.saveFile("crm/c1/doc/1.pdf", Buffer.from("abc"))).rejects.toThrow(
      InternalServerErrorException,
    );
  });

  it("signs PUT/GET/DELETE/HEAD requests with AWS4-HMAC-SHA256 and normalizes keys", async () => {
    process.env.STORAGE_BUCKET = "droo-bucket";
    process.env.STORAGE_ENDPOINT = "https://s3.example.com";
    process.env.STORAGE_REGION = "us-east-1";
    process.env.STORAGE_ACCESS_KEY = "test-access";
    process.env.STORAGE_SECRET_KEY = "test-secret";

    const fetchMock = jest
      .fn()
      .mockResolvedValueOnce({ ok: true, status: 200 }) // PUT
      .mockResolvedValueOnce({ ok: false, status: 404 }) // GET 404
      .mockResolvedValueOnce({ ok: true, status: 204 }) // DELETE
      .mockResolvedValueOnce({ ok: true, status: 200 }); // HEAD

    global.fetch = fetchMock as any;

    const adapter = new S3StorageAdapter();
    const res = await adapter.saveFile("crm/c1/file.txt", Buffer.from("hello"), "text/plain");
    expect(res).toEqual({ key: "crm/c1/file.txt", sizeBytes: 5 });

    const putCall = fetchMock.mock.calls[0];
    expect(String(putCall[0])).toBe("https://s3.example.com/droo-bucket/crm/c1/file.txt");
    expect(putCall[1].headers.Authorization).toContain("AWS4-HMAC-SHA256 Credential=test-access/");

    await expect(adapter.getFileBuffer("crm/c1/missing.txt")).rejects.toThrow(NotFoundException);
    await adapter.deleteFile("crm/c1/file.txt");
    expect(await adapter.fileExists("crm/c1/file.txt")).toBe(true);
  });

  describe("key security (normalizeKey)", () => {
    beforeEach(() => {
      process.env.STORAGE_BUCKET = "droo-bucket";
      process.env.STORAGE_ENDPOINT = "https://s3.example.com";
      process.env.STORAGE_REGION = "us-east-1";
      process.env.STORAGE_ACCESS_KEY = "test-access";
      process.env.STORAGE_SECRET_KEY = "test-secret";
      global.fetch = jest.fn().mockResolvedValue({ ok: true, status: 200 }) as any;
    });

    const badKeys = [
      "../crm/c1/file.txt",
      "crm/../../etc/passwd",
      "..%2fcrm/file.txt",
      "%2e%2e/crm/file.txt",
      "/crm/c1/file.txt",
      "crm//c1/file.txt",
      "crm/./c1/file.txt",
      "crm\\c1\\file.txt",
      "",
    ];

    it.each(badKeys)("rejects unsafe key %p", async (key) => {
      const adapter = new S3StorageAdapter();
      await expect(adapter.saveFile(key, Buffer.from("x"))).rejects.toBeInstanceOf(
        BadRequestException,
      );
      expect(global.fetch).not.toHaveBeenCalled();
    });

    it("accepts legitimate nested keys", async () => {
      const adapter = new S3StorageAdapter();
      const res = await adapter.saveFile("crm/c1/2026/file.txt", Buffer.from("x"));
      expect(res.key).toBe("crm/c1/2026/file.txt");
      expect(global.fetch).toHaveBeenCalledTimes(1);
    });
  });
});
