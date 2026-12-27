package com.zxc6458.pcrtoolbox;

import android.database.Cursor;
import android.database.sqlite.SQLiteDatabase;
import android.util.Base64;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.io.RandomAccessFile;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Date;
import java.util.HashMap;
import java.util.HashSet;
import java.util.Iterator;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.TimeZone;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.zip.GZIPInputStream;
import org.json.JSONArray;
import org.json.JSONObject;

@CapacitorPlugin(name = "PcrHttp")
public class PcrHttpPlugin extends Plugin {
    private static final String DEFAULT_API_ROOT = "https://le1-prod-all-gs-gzlj.bilibiligame.net/";
    private static final String DEFAULT_APP_VER = "11.7.2";
    private static final String ANDROID_UA =
        "Dalvik/2.1.0 (Linux, U, Android 5.1.1, PCRT00 Build/LMY48Z)";
    private static final byte[] SQLITE_MAGIC =
        "SQLite format 3\0".getBytes(StandardCharsets.US_ASCII);

    private final ExecutorService executor = Executors.newCachedThreadPool();

    @PluginMethod
    public void request(PluginCall call) {
        String urlStr = call.getString("url");
        if (urlStr == null || urlStr.isEmpty()) {
            call.reject("Missing url");
            return;
        }
        String method = call.getString("method", "POST");
        JSObject headers = call.getObject("headers", new JSObject());
        String bodyBase64 = call.getString("bodyBase64", "");
        int timeoutMs = call.getInt("timeoutMs", 25000);

        executor.execute(() -> {
            HttpURLConnection conn = null;
            try {
                URL url = new URL(urlStr);
                conn = (HttpURLConnection) url.openConnection();
                conn.setRequestMethod(method);
                conn.setConnectTimeout(timeoutMs);
                conn.setReadTimeout(timeoutMs);
                conn.setInstanceFollowRedirects(true);

                Iterator<String> keys = headers.keys();
                while (keys.hasNext()) {
                    String k = keys.next();
                    String v = headers.getString(k);
                    if (v != null) {
                        conn.setRequestProperty(k, v);
                    }
                }

                if (bodyBase64 != null && !bodyBase64.isEmpty()) {
                    byte[] bodyBytes = Base64.decode(bodyBase64, Base64.DEFAULT);
                    conn.setDoOutput(true);
                    conn.setFixedLengthStreamingMode(bodyBytes.length);
                    try (OutputStream os = conn.getOutputStream()) {
                        os.write(bodyBytes);
                    }
                }

                int status = conn.getResponseCode();
                InputStream is = status >= 400 ? conn.getErrorStream() : conn.getInputStream();
                byte[] respBytes = new byte[0];
                if (is != null) {
                    String encoding = conn.getContentEncoding();
                    InputStream stream =
                        "gzip".equalsIgnoreCase(encoding) ? new GZIPInputStream(is) : is;
                    respBytes = readAllBytes(stream);
                }

                JSObject respHeaders = new JSObject();
                for (Map.Entry<String, List<String>> entry : conn.getHeaderFields().entrySet()) {
                    if (entry.getKey() != null
                        && entry.getValue() != null
                        && !entry.getValue().isEmpty()) {
                        String key = entry.getKey().toLowerCase(Locale.ROOT);
                        if ("set-cookie".equals(key)) {
                            StringBuilder sb = new StringBuilder();
                            for (int i = 0; i < entry.getValue().size(); i++) {
                                if (i > 0) sb.append("\n");
                                sb.append(entry.getValue().get(i));
                            }
                            respHeaders.put(key, sb.toString());
                        } else {
                            respHeaders.put(key, entry.getValue().get(0));
                        }
                    }
                }

                JSObject result = new JSObject();
                result.put("status", status);
                result.put("headers", respHeaders);
                result.put("bodyBase64", Base64.encodeToString(respBytes, Base64.NO_WRAP));
                call.resolve(result);
            } catch (Exception e) {
                call.reject("HTTP error: " + e.getMessage(), e);
            } finally {
                if (conn != null) {
                    conn.disconnect();
                }
            }
        });
    }

    @PluginMethod
    public void fetchOfficialCharacters(PluginCall call) {
        executor.execute(() -> {
            try {
                JSObject payload = doFetchOfficialCharacters();
                call.resolve(payload);
            } catch (Exception e) {
                call.reject("拉取官方 master.mdb 失败：" + e.getMessage(), e);
            }
        });
    }

    private JSObject doFetchOfficialCharacters() throws Exception {
        String apiRoot = DEFAULT_API_ROOT;
        try {
            JSONObject idx = postJson(apiRoot + "source_ini/index?format=json", DEFAULT_APP_VER);
            JSONObject idxData = idx.optJSONObject("data");
            JSONArray servers = idxData != null ? idxData.optJSONArray("server") : null;
            if (servers != null && servers.length() > 0) {
                String candidate = servers.optString(0, "").trim();
                if (!candidate.isEmpty()) {
                    if (!candidate.startsWith("http")) candidate = "https://" + candidate;
                    if (!candidate.endsWith("/")) candidate += "/";
                    apiRoot = candidate;
                }
            }
        } catch (Exception ignored) {
            // fallback to default root
        }

        String appVer = DEFAULT_APP_VER;
        String manifestVer = "";
        String cdnBase = "";
        Pattern verPattern = Pattern.compile("gzlj_(\\d+\\.\\d+\\.\\d+)");
        for (int attempt = 0; attempt < 3; attempt++) {
            JSONObject maint =
                postJson(apiRoot + "source_ini/get_maintenance_status?format=json", appVer);
            JSONObject dh = maint.optJSONObject("data_headers");
            String storeUrl = dh != null ? dh.optString("store_url", "") : "";
            Matcher m = verPattern.matcher(storeUrl);
            if (m.find() && !m.group(1).equals(appVer)) {
                appVer = m.group(1);
                continue;
            }
            JSONObject data = maint.optJSONObject("data");
            if (data != null) {
                manifestVer = data.optString("required_manifest_ver", "").trim();
                if (manifestVer.isEmpty()) {
                    manifestVer = data.optString("manifest_ver", "").trim();
                }
                JSONArray resArr = data.optJSONArray("resource");
                if (resArr != null && resArr.length() > 0) {
                    cdnBase = resArr.optString(0, "").trim();
                }
            }
            break;
        }
        if (manifestVer.isEmpty() || cdnBase.isEmpty()) {
            throw new IllegalStateException("无法获取国服最新资源版本号或 CDN 地址");
        }
        if (!cdnBase.startsWith("http")) cdnBase = "https://" + cdnBase;
        if (!cdnBase.endsWith("/")) cdnBase += "/";

        File cacheDir = new File(getContext().getCacheDir(), "pcr_master");
        if (!cacheDir.exists() && !cacheDir.mkdirs()) {
            throw new IllegalStateException("无法创建缓存目录");
        }
        File mdbFile = new File(cacheDir, "master_" + manifestVer + ".mdb");

        if (!mdbFile.isFile() || mdbFile.length() < 1024 * 1024) {
            String manifestUrl =
                cdnBase
                    + "Manifest/AssetBundles/Android/"
                    + manifestVer
                    + "/manifest/masterdata_assetmanifest";
            String manifestText = new String(downloadBytes(manifestUrl, 30000), StandardCharsets.UTF_8);
            String shortHash = "";
            for (String line : manifestText.split("\\r?\\n")) {
                String[] parts = line.split(",");
                if (parts.length >= 3 && parts[0].contains("masterdata_master.unity3d")) {
                    shortHash = parts[2].trim();
                    break;
                }
            }
            if (shortHash.length() < 4) {
                throw new IllegalStateException("manifest 中未找到 masterdata_master.unity3d 哈希");
            }
            String bundleUrl =
                cdnBase
                    + "pool/AssetBundles/Android/"
                    + shortHash.substring(0, 2)
                    + "/"
                    + shortHash;
            File bundleFile = new File(cacheDir, "bundle.tmp");
            File rawFile = new File(cacheDir, "unityfs_raw.tmp");
            File mdbTmp = new File(cacheDir, "master_" + manifestVer + ".mdb.tmp");
            try {
                downloadToFile(bundleUrl, bundleFile, 60000);
                extractSqliteFromUnityFsFile(bundleFile, rawFile, mdbTmp);
                if (mdbFile.exists()) {
                    //noinspection ResultOfMethodCallIgnored
                    mdbFile.delete();
                }
                if (!mdbTmp.renameTo(mdbFile)) {
                    throw new IllegalStateException("保存 master.mdb 缓存失败");
                }
                // 清理旧版本缓存
                File[] existing = cacheDir.listFiles();
                if (existing != null) {
                    for (File f : existing) {
                        if (f.getName().startsWith("master_")
                            && f.getName().endsWith(".mdb")
                            && !f.getName().equals(mdbFile.getName())) {
                            //noinspection ResultOfMethodCallIgnored
                            f.delete();
                        }
                    }
                }
            } finally {
                //noinspection ResultOfMethodCallIgnored
                bundleFile.delete();
                //noinspection ResultOfMethodCallIgnored
                rawFile.delete();
                if (mdbTmp.exists()) {
                    //noinspection ResultOfMethodCallIgnored
                    mdbTmp.delete();
                }
            }
        }

        JSArray characters = parseMasterCharacters(mdbFile);
        SimpleDateFormat isoFmt = new SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss'+08:00'", Locale.US);
        isoFmt.setTimeZone(TimeZone.getTimeZone("Asia/Shanghai"));
        JSObject result = new JSObject();
        result.put("source", "official_master_mdb");
        result.put("manifest_ver", manifestVer);
        result.put("fetched_at", isoFmt.format(new Date()));
        result.put("total", characters.length());
        result.put("characters", characters);
        return result;
    }

    private JSONObject postJson(String urlStr, String appVer) throws Exception {
        HttpURLConnection conn = (HttpURLConnection) new URL(urlStr).openConnection();
        try {
            conn.setRequestMethod("POST");
            conn.setConnectTimeout(20000);
            conn.setReadTimeout(20000);
            conn.setDoOutput(true);
            conn.setRequestProperty("Content-Type", "application/json");
            conn.setRequestProperty("User-Agent", ANDROID_UA);
            conn.setRequestProperty("APP-VER", appVer);
            conn.setRequestProperty("RES-VER", "10002200");
            conn.setRequestProperty("PLATFORM", "2");
            conn.setRequestProperty("PLATFORM-ID", "2");
            conn.setRequestProperty("CHANNEL-ID", "1");
            conn.setRequestProperty("DEVICE", "2");
            conn.setRequestProperty("LOCALE", "CN");
            byte[] body = "{\"viewer_id\":\"0\"}".getBytes(StandardCharsets.UTF_8);
            conn.setFixedLengthStreamingMode(body.length);
            try (OutputStream os = conn.getOutputStream()) {
                os.write(body);
            }
            InputStream is = conn.getResponseCode() >= 400 ? conn.getErrorStream() : conn.getInputStream();
            String text = is != null ? new String(readAllBytes(is), StandardCharsets.UTF_8) : "{}";
            return new JSONObject(text);
        } finally {
            conn.disconnect();
        }
    }

    private byte[] downloadBytes(String urlStr, int timeoutMs) throws Exception {
        HttpURLConnection conn = (HttpURLConnection) new URL(urlStr).openConnection();
        try {
            conn.setRequestMethod("GET");
            conn.setConnectTimeout(timeoutMs);
            conn.setReadTimeout(timeoutMs);
            conn.setInstanceFollowRedirects(true);
            int status = conn.getResponseCode();
            if (status >= 400) {
                throw new IllegalStateException("下载失败 HTTP " + status + ": " + urlStr);
            }
            return readAllBytes(conn.getInputStream());
        } finally {
            conn.disconnect();
        }
    }

    private void downloadToFile(String urlStr, File outFile, int timeoutMs) throws Exception {
        HttpURLConnection conn = (HttpURLConnection) new URL(urlStr).openConnection();
        try {
            conn.setRequestMethod("GET");
            conn.setConnectTimeout(timeoutMs);
            conn.setReadTimeout(timeoutMs);
            conn.setInstanceFollowRedirects(true);
            int status = conn.getResponseCode();
            if (status >= 400) {
                throw new IllegalStateException("下载 masterdata 包失败 HTTP " + status);
            }
            try (InputStream is = conn.getInputStream();
                FileOutputStream fos = new FileOutputStream(outFile)) {
                byte[] buf = new byte[16384];
                int n;
                while ((n = is.read(buf)) != -1) {
                    fos.write(buf, 0, n);
                }
            }
        } finally {
            conn.disconnect();
        }
    }

    private static byte[] readAllBytes(InputStream stream) throws Exception {
        try (InputStream in = stream;
            ByteArrayOutputStream baos = new ByteArrayOutputStream()) {
            byte[] buf = new byte[16384];
            int n;
            while ((n = in.read(buf)) != -1) {
                baos.write(buf, 0, n);
            }
            return baos.toByteArray();
        }
    }

    // ── UnityFS 解包 + 纯 Java LZ4 块解压 ──────────────────────────────────

    private static String readCStr(RandomAccessFile raf) throws Exception {
        ByteArrayOutputStream baos = new ByteArrayOutputStream();
        int b;
        while ((b = raf.read()) != -1 && b != 0) {
            baos.write(b);
        }
        return new String(baos.toByteArray(), StandardCharsets.UTF_8);
    }

    private static void extractSqliteFromUnityFsFile(File bundleFile, File rawOut, File mdbOut)
        throws Exception {
        long totalLen = bundleFile.length();
        try (RandomAccessFile raf = new RandomAccessFile(bundleFile, "r")) {
            String sig = readCStr(raf);
            if (!"UnityFS".equals(sig)) {
                throw new IllegalStateException("不是有效的 UnityFS 包：" + sig);
            }
            int version = raf.readInt();
            readCStr(raf); // unityVer
            readCStr(raf); // unityRev
            raf.readLong(); // size
            int cBlocksSize = raf.readInt();
            int uBlocksSize = raf.readInt();
            int flags = raf.readInt();

            long pos = raf.getFilePointer();
            if (version >= 7) {
                pos = (pos + 15L) & ~15L;
            }
            int compType = flags & 0x3F;
            byte[] blocksInfoBytes = new byte[cBlocksSize];
            long dataStart;
            if ((flags & 0x80) != 0) {
                raf.seek(totalLen - cBlocksSize);
                raf.readFully(blocksInfoBytes);
                dataStart = pos;
            } else {
                raf.seek(pos);
                raf.readFully(blocksInfoBytes);
                dataStart = pos + cBlocksSize;
            }
            if ((flags & 0x200) != 0) {
                dataStart = (dataStart + 15L) & ~15L;
            }

            byte[] blocksInfo;
            if (compType == 0) {
                blocksInfo = blocksInfoBytes;
            } else if (compType == 2 || compType == 3) {
                blocksInfo = lz4BlockDecompress(blocksInfoBytes, 0, blocksInfoBytes.length, uBlocksSize);
            } else {
                throw new IllegalStateException("不支持的 UnityFS 头压缩类型：" + compType);
            }

            int bpos = 16; // skip 16-byte hash
            int blockCount = readIntBE(blocksInfo, bpos);
            bpos += 4;
            int[] uSizes = new int[blockCount];
            int[] cSizes = new int[blockCount];
            int[] bFlags = new int[blockCount];
            for (int i = 0; i < blockCount; i++) {
                uSizes[i] = readIntBE(blocksInfo, bpos);
                cSizes[i] = readIntBE(blocksInfo, bpos + 4);
                bFlags[i] = readUShortBE(blocksInfo, bpos + 8);
                bpos += 10;
            }

            raf.seek(dataStart);
            try (FileOutputStream fos = new FileOutputStream(rawOut)) {
                byte[] compBuf = new byte[0];
                for (int i = 0; i < blockCount; i++) {
                    int cSz = cSizes[i];
                    int uSz = uSizes[i];
                    int bc = bFlags[i] & 0x3F;
                    if (compBuf.length < cSz) {
                        compBuf = new byte[cSz];
                    }
                    raf.readFully(compBuf, 0, cSz);
                    if (bc == 0) {
                        fos.write(compBuf, 0, cSz);
                    } else if (bc == 2 || bc == 3) {
                        byte[] dec = lz4BlockDecompress(compBuf, 0, cSz, uSz);
                        fos.write(dec);
                    } else {
                        throw new IllegalStateException("不支持的 UnityFS 块压缩类型：" + bc);
                    }
                }
            }
        }

        // 在解压后的流中查找 SQLite header 并写出 master.mdb
        long rawLen = rawOut.length();
        long sqliteOffset = findPatternOffset(rawOut, SQLITE_MAGIC);
        if (sqliteOffset < 0) {
            throw new IllegalStateException("在 masterdata 包中未找到 SQLite 数据库");
        }
        try (RandomAccessFile rawRaf = new RandomAccessFile(rawOut, "r");
            FileOutputStream fos = new FileOutputStream(mdbOut)) {
            long copyLen = rawLen - sqliteOffset;
            if (sqliteOffset >= 4) {
                rawRaf.seek(sqliteOffset - 4);
                long dbLen = readUInt32LE(rawRaf);
                if (dbLen > 1024 && dbLen <= rawLen - sqliteOffset) {
                    copyLen = dbLen;
                }
            }
            rawRaf.seek(sqliteOffset);
            byte[] buf = new byte[32768];
            long remaining = copyLen;
            while (remaining > 0) {
                int toRead = (int) Math.min(buf.length, remaining);
                int n = rawRaf.read(buf, 0, toRead);
                if (n <= 0) break;
                fos.write(buf, 0, n);
                remaining -= n;
            }
        }
    }

    private static long findPatternOffset(File file, byte[] pattern) throws Exception {
        byte[] buf = new byte[262144];
        long offset = 0;
        int carry = 0;
        try (RandomAccessFile raf = new RandomAccessFile(file, "r")) {
            while (true) {
                int n = raf.read(buf, carry, buf.length - carry);
                if (n <= 0) break;
                int total = carry + n;
                int limit = total - pattern.length;
                for (int i = 0; i <= limit; i++) {
                    boolean match = true;
                    for (int j = 0; j < pattern.length; j++) {
                        if (buf[i + j] != pattern[j]) {
                            match = false;
                            break;
                        }
                    }
                    if (match) {
                        return offset + i;
                    }
                }
                int keep = Math.min(pattern.length - 1, total);
                System.arraycopy(buf, total - keep, buf, 0, keep);
                offset += (total - keep);
                carry = keep;
            }
        }
        return -1;
    }

    private static int readIntBE(byte[] b, int off) {
        return ((b[off] & 0xFF) << 24)
            | ((b[off + 1] & 0xFF) << 16)
            | ((b[off + 2] & 0xFF) << 8)
            | (b[off + 3] & 0xFF);
    }

    private static int readUShortBE(byte[] b, int off) {
        return ((b[off] & 0xFF) << 8) | (b[off + 1] & 0xFF);
    }

    private static long readUInt32LE(RandomAccessFile raf) throws Exception {
        int b0 = raf.read() & 0xFF;
        int b1 = raf.read() & 0xFF;
        int b2 = raf.read() & 0xFF;
        int b3 = raf.read() & 0xFF;
        return ((long) b0) | ((long) b1 << 8) | ((long) b2 << 16) | ((long) b3 << 24);
    }

    private static byte[] lz4BlockDecompress(byte[] src, int srcOff, int srcLen, int dstLen) {
        byte[] dst = new byte[dstLen];
        int ip = srcOff;
        int iEnd = srcOff + srcLen;
        int op = 0;
        while (ip < iEnd) {
            int token = src[ip++] & 0xFF;
            int litLen = token >>> 4;
            if (litLen == 15) {
                int add;
                do {
                    if (ip >= iEnd) throw new IllegalArgumentException("LZ4 truncated literal length");
                    add = src[ip++] & 0xFF;
                    litLen += add;
                } while (add == 255);
            }
            if (ip + litLen > iEnd || op + litLen > dstLen) {
                throw new IllegalArgumentException("LZ4 literal overflow");
            }
            System.arraycopy(src, ip, dst, op, litLen);
            ip += litLen;
            op += litLen;
            if (ip >= iEnd) break;

            if (ip + 2 > iEnd) throw new IllegalArgumentException("LZ4 truncated match offset");
            int offset = (src[ip] & 0xFF) | ((src[ip + 1] & 0xFF) << 8);
            ip += 2;
            if (offset == 0 || offset > op) {
                throw new IllegalArgumentException("LZ4 invalid match offset: " + offset);
            }

            int matchLen = (token & 0x0F) + 4;
            if ((token & 0x0F) == 15) {
                int add;
                do {
                    if (ip >= iEnd) throw new IllegalArgumentException("LZ4 truncated match length");
                    add = src[ip++] & 0xFF;
                    matchLen += add;
                } while (add == 255);
            }
            if (op + matchLen > dstLen) {
                throw new IllegalArgumentException("LZ4 match overflow");
            }
            int matchPos = op - offset;
            for (int i = 0; i < matchLen; i++) {
                dst[op++] = dst[matchPos++];
            }
        }
        return dst;
    }

    // ── SQLite 动态识别 unit_data 与 unit_talent ─────────────────────────

    private static String talentName(int id) {
        switch (id) {
            case 1: return "火";
            case 2: return "水";
            case 3: return "风";
            case 4: return "光";
            case 5: return "暗";
            default: return "火";
        }
    }

    private static JSArray avatarColors(String attr) {
        JSArray arr = new JSArray();
        switch (attr) {
            case "水": arr.put("#7cc7ff"); arr.put("#2f7dd8"); break;
            case "风": arr.put("#86e3a5"); arr.put("#2fa36b"); break;
            case "光": arr.put("#ffe08a"); arr.put("#d9a520"); break;
            case "暗": arr.put("#b79cff"); arr.put("#5b3fd6"); break;
            default:   arr.put("#ff9a76"); arr.put("#e8503a"); break;
        }
        return arr;
    }

    private static class UnitTableMeta {
        String table;
        int uidIdx = -1;
        int nameIdx = -1;
        int commentIdx = -1;
        int startIdx = -1;
        int searchIdx = -1;
        int rarityIdx = -1;
        int limitedIdx = -1;
    }

    private static List<String> listTables(SQLiteDatabase db) {
        List<String> tables = new ArrayList<>();
        try (Cursor c = db.rawQuery(
            "SELECT name FROM sqlite_master WHERE type='table'", null)) {
            while (c.moveToNext()) {
                tables.add(c.getString(0));
            }
        }
        return tables;
    }

    private static UnitTableMeta findUnitDataTable(SQLiteDatabase db, List<String> tables) {
        for (String table : tables) {
            List<String> colNames = new ArrayList<>();
            List<String> textCols = new ArrayList<>();
            try (Cursor c = db.rawQuery("PRAGMA table_info(\"" + table + "\")", null)) {
                while (c.moveToNext()) {
                    String name = c.getString(1);
                    String type = c.getString(2) != null ? c.getString(2).toUpperCase(Locale.ROOT) : "";
                    colNames.add(name);
                    if (type.contains("TEXT")) {
                        textCols.add(name);
                    }
                }
            }
            if (colNames.size() < 15 || textCols.size() < 3) continue;

            for (String col : textCols) {
                try (Cursor r = db.rawQuery(
                    "SELECT * FROM \"" + table + "\" WHERE \"" + col + "\" = ? LIMIT 1",
                    new String[] {"佩可莉姆"})) {
                    if (!r.moveToFirst()) continue;
                    int colCount = r.getColumnCount();
                    int uidIdx = -1;
                    int nameIdx = -1;
                    int commentIdx = -1;
                    int startIdx = -1;
                    int searchIdx = -1;
                    int[] pecoInts = new int[colCount];
                    boolean[] pecoIsInt = new boolean[colCount];

                    for (int i = 0; i < colCount; i++) {
                        int type = r.getType(i);
                        if (type == Cursor.FIELD_TYPE_INTEGER) {
                            long val = r.getLong(i);
                            pecoInts[i] = (int) val;
                            pecoIsInt[i] = true;
                            if (val == 105801 && uidIdx < 0) uidIdx = i;
                            if (val == 155 && searchIdx < 0) searchIdx = i;
                        } else if (type == Cursor.FIELD_TYPE_STRING) {
                            String s = r.getString(i);
                            if ("佩可莉姆".equals(s) && nameIdx < 0) nameIdx = i;
                            if (s != null && s.contains("【物理】") && s.contains("前卫")) commentIdx = i;
                            if (s != null && s.contains("2020/01/01") && startIdx < 0) startIdx = i;
                        }
                    }
                    if (uidIdx < 0 || nameIdx < 0 || commentIdx < 0) continue;

                    UnitTableMeta meta = new UnitTableMeta();
                    meta.table = table;
                    meta.uidIdx = uidIdx;
                    meta.nameIdx = nameIdx;
                    meta.commentIdx = commentIdx;
                    meta.startIdx = startIdx;
                    meta.searchIdx = searchIdx;

                    String uidCol = colNames.get(uidIdx);
                    try (Cursor rc = db.rawQuery(
                        "SELECT * FROM \"" + table + "\" WHERE \"" + uidCol + "\" = 107101 LIMIT 1",
                        null)) {
                        if (rc.moveToFirst()) {
                            for (int i = 0; i < colCount; i++) {
                                if (pecoIsInt[i] && rc.getType(i) == Cursor.FIELD_TYPE_INTEGER) {
                                    int cv = (int) rc.getLong(i);
                                    if (pecoInts[i] == 1 && cv == 3 && meta.rarityIdx < 0) {
                                        meta.rarityIdx = i;
                                    } else if (pecoInts[i] == 0
                                        && cv == 1
                                        && i != uidIdx
                                        && i != nameIdx
                                        && i != commentIdx
                                        && meta.limitedIdx < 0) {
                                        meta.limitedIdx = i;
                                    } else if (meta.searchIdx < 0 && pecoInts[i] == 155 && cv == 290) {
                                        meta.searchIdx = i;
                                    }
                                }
                            }
                        }
                    }
                    return meta;
                } catch (Exception ignored) {
                    // skip non-matching table/column
                }
            }
        }
        throw new IllegalStateException("在 master.mdb 中未能识别角色主数据表");
    }

    private static Map<Integer, Integer> findUnitTalentMap(SQLiteDatabase db, List<String> tables) {
        for (String table : tables) {
            int colCount = 0;
            try (Cursor c = db.rawQuery("PRAGMA table_info(\"" + table + "\")", null)) {
                while (c.moveToNext()) colCount++;
            }
            if (colCount != 2) continue;

            int rowCount = 0;
            try (Cursor c = db.rawQuery("SELECT COUNT(*) FROM \"" + table + "\"", null)) {
                if (c.moveToFirst()) rowCount = c.getInt(0);
            }
            if (rowCount < 200 || rowCount > 800) continue;

            List<int[]> rows = new ArrayList<>(rowCount);
            boolean allInt = true;
            try (Cursor c = db.rawQuery("SELECT * FROM \"" + table + "\"", null)) {
                while (c.moveToNext()) {
                    if (c.getType(0) != Cursor.FIELD_TYPE_INTEGER
                        || c.getType(1) != Cursor.FIELD_TYPE_INTEGER) {
                        allInt = false;
                        break;
                    }
                    rows.add(new int[] {c.getInt(0), c.getInt(1)});
                }
            }
            if (!allInt || rows.isEmpty()) continue;

            for (int[] order : new int[][] {{0, 1}, {1, 0}}) {
                int uCol = order[0];
                int tCol = order[1];
                Set<Integer> talents = new HashSet<>();
                Map<Integer, Integer> map = new HashMap<>();
                boolean valid = true;
                for (int[] row : rows) {
                    int tv = row[tCol];
                    if (tv < 1 || tv > 5) {
                        valid = false;
                        break;
                    }
                    talents.add(tv);
                    map.put(row[uCol], tv);
                }
                if (valid
                    && talents.size() == 5
                    && Integer.valueOf(1).equals(map.get(107101))
                    && Integer.valueOf(2).equals(map.get(105801))) {
                    return map;
                }
            }
        }
        return new HashMap<>();
    }

    private static JSArray parseMasterCharacters(File mdbFile) {
        SQLiteDatabase db =
            SQLiteDatabase.openDatabase(
                mdbFile.getAbsolutePath(), null, SQLiteDatabase.OPEN_READONLY);
        try {
            List<String> tables = listTables(db);
            UnitTableMeta meta = findUnitDataTable(db, tables);
            Map<Integer, Integer> talentMap = findUnitTalentMap(db, tables);

            List<JSObject> list = new ArrayList<>();
            Set<String> seen = new HashSet<>();
            try (Cursor c = db.rawQuery("SELECT * FROM \"" + meta.table + "\"", null)) {
                while (c.moveToNext()) {
                    if (c.getType(meta.uidIdx) != Cursor.FIELD_TYPE_INTEGER) continue;
                    int uid = c.getInt(meta.uidIdx);
                    if (uid < 100000 || uid >= 200000 || uid % 100 != 1) continue;
                    if (c.getType(meta.nameIdx) != Cursor.FIELD_TYPE_STRING) continue;
                    String name = c.getString(meta.nameIdx);
                    if (name == null) continue;
                    name = name.trim();
                    if (name.isEmpty()) continue;
                    String charId = String.valueOf(uid / 100);
                    if (!seen.add(charId)) continue;

                    String rawComment = c.getType(meta.commentIdx) == Cursor.FIELD_TYPE_STRING
                        ? c.getString(meta.commentIdx)
                        : "";
                    String comment = rawComment != null
                        ? rawComment.replace("\\n", "\n").trim()
                        : "";
                    String attackType = comment.contains("【魔法】") ? "魔法" : "物理";
                    String head = comment.length() > 16 ? comment.substring(0, 16) : comment;
                    String position;
                    if (head.contains("前卫")) {
                        position = "前卫";
                    } else if (head.contains("中卫")) {
                        position = "中卫";
                    } else if (head.contains("后卫")) {
                        position = "后卫";
                    } else {
                        int width = meta.searchIdx >= 0 && c.getType(meta.searchIdx) == Cursor.FIELD_TYPE_INTEGER
                            ? c.getInt(meta.searchIdx)
                            : 0;
                        position = width > 0 ? (width < 300 ? "前卫" : (width < 600 ? "中卫" : "后卫")) : "中卫";
                    }

                    Integer talentId = talentMap.get(uid);
                    String attribute = talentName(talentId != null ? talentId : 1);
                    String startRaw = meta.startIdx >= 0 && c.getType(meta.startIdx) == Cursor.FIELD_TYPE_STRING
                        ? c.getString(meta.startIdx)
                        : "";
                    String implementDate = "";
                    if (startRaw != null && !startRaw.isEmpty()) {
                        implementDate = startRaw.split(" ")[0].replace('/', '-');
                    }
                    boolean isLimited = meta.limitedIdx >= 0
                        && c.getType(meta.limitedIdx) == Cursor.FIELD_TYPE_INTEGER
                        && c.getInt(meta.limitedIdx) != 0;
                    int initialRarity = meta.rarityIdx >= 0
                        && c.getType(meta.rarityIdx) == Cursor.FIELD_TYPE_INTEGER
                        ? c.getInt(meta.rarityIdx)
                        : 3;

                    JSObject obj = new JSObject();
                    obj.put("id", charId);
                    obj.put("unit_id", uid);
                    obj.put("name", name);
                    obj.put("nameJp", "");
                    obj.put("attribute", attribute);
                    obj.put("attackType", attackType);
                    obj.put("role", "攻击");
                    obj.put("position", position);
                    obj.put("limitedType", isLimited ? "限定角色" : "常驻角色");
                    obj.put("initialRarity", initialRarity);
                    obj.put("sixStar", false);
                    obj.put("weapon1", 0);
                    obj.put("weapon2", 0);
                    obj.put("implementDate", implementDate);
                    obj.put("comment", comment);
                    obj.put("avatar", avatarColors(attribute));
                    list.add(obj);
                }
            }

            Collections.sort(list, (a, b) -> {
                String da = a.optString("implementDate", "");
                String db2 = b.optString("implementDate", "");
                int cmp = db2.compareTo(da);
                if (cmp != 0) return cmp;
                return Integer.compare(
                    Integer.parseInt(b.optString("id", "0")),
                    Integer.parseInt(a.optString("id", "0")));
            });

            JSArray arr = new JSArray();
            for (JSObject item : list) {
                arr.put(item);
            }
            return arr;
        } finally {
            db.close();
        }
    }
}
