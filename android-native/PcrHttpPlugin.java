package com.zxc6458.pcrtoolbox;

import android.util.Base64;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.Iterator;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.zip.GZIPInputStream;

@CapacitorPlugin(name = "PcrHttp")
public class PcrHttpPlugin extends Plugin {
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
                    InputStream stream = "gzip".equalsIgnoreCase(encoding) ? new GZIPInputStream(is) : is;
                    ByteArrayOutputStream baos = new ByteArrayOutputStream();
                    byte[] buf = new byte[8192];
                    int n;
                    while ((n = stream.read(buf)) != -1) {
                        baos.write(buf, 0, n);
                    }
                    stream.close();
                    respBytes = baos.toByteArray();
                }

                JSObject respHeaders = new JSObject();
                for (Map.Entry<String, List<String>> entry : conn.getHeaderFields().entrySet()) {
                    if (entry.getKey() != null && entry.getValue() != null && !entry.getValue().isEmpty()) {
                        String key = entry.getKey().toLowerCase();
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
}
