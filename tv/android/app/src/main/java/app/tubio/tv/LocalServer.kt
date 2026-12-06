package app.tubio.tv

import android.content.res.AssetManager
import android.util.Log
import okhttp3.Headers
import okhttp3.MediaType.Companion.toMediaTypeOrNull
import okhttp3.OkHttpClient
import okhttp3.Protocol
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONObject
import java.io.BufferedInputStream
import java.io.ByteArrayOutputStream
import java.io.IOException
import java.io.InputStream
import java.io.OutputStream
import java.net.InetAddress
import java.net.ServerSocket
import java.net.Socket
import java.net.SocketException
import java.net.URLDecoder
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

/**
 * Loopback HTTP server that does two jobs:
 *  1. serves the web app from the APK assets (`/…`), so the page has a stable same-origin URL;
 *  2. forwards YouTube traffic (`/__p/<host>/<path>`) natively, restoring the headers a WebView
 *     isn't allowed to send (User-Agent, Origin, Cookie…) and streaming the response back as it arrives.
 *
 * Same origin means no CORS checks or preflights. Only loopback connections are accepted, proxy calls must carry the
 * per-launch secret, and only an allowlist of hosts can be reached.
 */
class LocalServer(
    private val assets: AssetManager,
    private val secret: String
) {
    private val client = OkHttpClient.Builder()
        .connectTimeout(15, TimeUnit.SECONDS)
        .readTimeout(30, TimeUnit.SECONDS)
        .writeTimeout(30, TimeUnit.SECONDS)
        .protocols(listOf(Protocol.HTTP_2, Protocol.HTTP_1_1))
        .followRedirects(true)
        .retryOnConnectionFailure(true)
        .build()
    private val pool = Executors.newCachedThreadPool { r -> Thread(r, "tubio-http").apply { isDaemon = true } }
    private var serverSocket: ServerSocket? = null

    var port: Int = 0
        private set

    fun start(preferredPort: Int): Int {
        val loopback = InetAddress.getByName("127.0.0.1")
        var socket: ServerSocket? = null
        for (candidate in preferredPort until preferredPort + 20) {
            try {
                socket = ServerSocket(candidate, 64, loopback)
                break
            } catch (_: IOException) {
                // Port taken: try the next one.
            }
        }
        val bound = socket ?: ServerSocket(0, 64, loopback)
        serverSocket = bound
        port = bound.localPort
        Thread({ acceptLoop(bound) }, "tubio-http-accept").apply { isDaemon = true }.start()
        Log.i(TAG, "Listening on 127.0.0.1:$port")
        return port
    }

    fun stop() {
        try {
            serverSocket?.close()
        } catch (_: IOException) {
        }
        pool.shutdownNow()
    }

    private fun acceptLoop(server: ServerSocket) {
        while (!server.isClosed) {
            val socket = try {
                server.accept()
            } catch (_: IOException) {
                break
            }
            if (!socket.inetAddress.isLoopbackAddress) {
                socket.close()
                continue
            }
            pool.execute { handleConnection(socket) }
        }
    }

    private class HttpRequest(
        val method: String,
        val target: String,
        val headers: Map<String, String>,
        val body: ByteArray?
    )

    private fun handleConnection(socket: Socket) {
        socket.use { s ->
            s.tcpNoDelay = true
            s.soTimeout = 60_000
            val input = BufferedInputStream(s.getInputStream(), 16 * 1024)
            val output = s.getOutputStream()
            try {
                while (true) {
                    val request = readRequest(input) ?: return
                    val keepAlive = !request.headers["connection"].equals("close", ignoreCase = true)
                    route(request, output)
                    output.flush()
                    if (!keepAlive) return
                }
            } catch (_: SocketException) {
                // The page dropped the connection (seek, aborted fetch): nothing to do.
            } catch (e: IOException) {
                Log.d(TAG, "Connection ended: ${e.message}")
            }
        }
    }

    private fun readRequest(input: InputStream): HttpRequest? {
        val head = readHead(input) ?: return null
        val lines = head.split("\r\n")
        val requestLine = lines.firstOrNull()?.split(" ") ?: return null
        if (requestLine.size < 2) return null
        val headers = HashMap<String, String>()
        for (line in lines.drop(1)) {
            val idx = line.indexOf(':')
            if (idx > 0) headers[line.substring(0, idx).trim().lowercase()] = line.substring(idx + 1).trim()
        }
        val length = headers["content-length"]?.toIntOrNull() ?: 0
        val body = if (length > 0) readExactly(input, length) else null
        return HttpRequest(requestLine[0].uppercase(), requestLine[1], headers, body)
    }

    private fun readHead(input: InputStream): String? {
        val buf = ByteArrayOutputStream(1024)
        var matched = 0
        while (true) {
            val b = input.read()
            if (b == -1) return if (buf.size() == 0) null else throw IOException("Truncated request head")
            buf.write(b)
            matched = when {
                b == '\r'.code && (matched == 0 || matched == 2) -> matched + 1
                b == '\n'.code && (matched == 1 || matched == 3) -> matched + 1
                else -> 0
            }
            if (matched == 4) break
            if (buf.size() > MAX_HEAD_BYTES) throw IOException("Request head too large")
        }
        return buf.toString(Charsets.ISO_8859_1.name()).trimEnd()
    }

    private fun readExactly(input: InputStream, length: Int): ByteArray {
        if (length > MAX_BODY_BYTES) throw IOException("Request body too large")
        val out = ByteArray(length)
        var read = 0
        while (read < length) {
            val n = input.read(out, read, length - read)
            if (n == -1) throw IOException("Truncated request body")
            read += n
        }
        return out
    }

    private fun route(request: HttpRequest, output: OutputStream) {
        if (request.target.startsWith(PROXY_PREFIX)) {
            if (request.headers[SECRET_HEADER] != secret) {
                writeSimple(output, 403, "Forbidden", "text/plain", "forbidden".toByteArray())
                return
            }
            proxy(request, output)
            return
        }
        if (request.method != "GET" && request.method != "HEAD") {
            writeSimple(output, 405, "Method Not Allowed", "text/plain", ByteArray(0))
            return
        }
        serveAsset(request, output)
    }

    // ---------------------------------------------------------------- assets

    private fun serveAsset(request: HttpRequest, output: OutputStream) {
        var path = request.target.substringBefore('?').substringBefore('#')
        path = URLDecoder.decode(path, "UTF-8")
        if (path == "/" || path.isEmpty()) path = "/index.html"
        if (path.contains("..")) {
            writeSimple(output, 400, "Bad Request", "text/plain", ByteArray(0))
            return
        }
        val assetPath = "www$path"
        val bytes = try {
            assets.open(assetPath).use { it.readBytes() }
        } catch (_: IOException) {
            writeSimple(output, 404, "Not Found", "text/plain", "not found".toByteArray())
            return
        }
        val body = if (path == "/index.html") {
            String(bytes, Charsets.UTF_8).replace(SECRET_PLACEHOLDER, secret).toByteArray(Charsets.UTF_8)
        } else {
            bytes
        }
        val cache = if (path.startsWith("/assets/")) "public, max-age=31536000, immutable" else "no-cache"
        val head = StringBuilder()
            .append("HTTP/1.1 200 OK\r\n")
            .append("Content-Type: ").append(mimeFor(path)).append("\r\n")
            .append("Content-Length: ").append(body.size).append("\r\n")
            .append("Cache-Control: ").append(cache).append("\r\n")
            .append("Connection: keep-alive\r\n\r\n")
        output.write(head.toString().toByteArray(Charsets.ISO_8859_1))
        if (request.method != "HEAD") output.write(body)
    }

    // ----------------------------------------------------------------- proxy

    private fun proxy(request: HttpRequest, output: OutputStream) {
        // /__p/<host>/<path>?<query>
        val rest = request.target.removePrefix(PROXY_PREFIX)
        val slash = rest.indexOf('/')
        val host = (if (slash >= 0) rest.substring(0, slash) else rest.substringBefore('?')).lowercase()
        val pathAndQuery = if (slash >= 0) rest.substring(slash) else "/" + rest.substringAfter('?', "").let { if (it.isEmpty()) "" else "?$it" }
        if (!isAllowedHost(host)) {
            writeSimple(output, 403, "Forbidden", "text/plain", "host not allowed".toByteArray())
            return
        }
        val url = "https://$host$pathAndQuery"

        val forwarded = Headers.Builder()
        request.headers[TUNNEL_HEADER]?.let { encoded ->
            try {
                val json = JSONObject(URLDecoder.decode(encoded, "UTF-8"))
                for (key in json.keys()) {
                    val name = key.lowercase()
                    if (name in DROPPED_REQUEST_HEADERS) continue
                    forwarded.add(key, json.getString(key))
                }
            } catch (e: Exception) {
                Log.w(TAG, "Bad tunnel header: ${e.message}")
            }
        }
        val contentType = request.headers["content-type"]
        if (contentType != null && forwarded["content-type"] == null) forwarded.add("Content-Type", contentType)
        if (forwarded["user-agent"] == null) forwarded.add("User-Agent", DEFAULT_UA)

        val body = when (request.method) {
            "GET", "HEAD" -> null
            else -> (request.body ?: ByteArray(0)).toRequestBody(forwarded["content-type"]?.toMediaTypeOrNull())
        }

        val upstream = try {
            client.newCall(Request.Builder().url(url).headers(forwarded.build()).method(request.method, body).build()).execute()
        } catch (e: IOException) {
            Log.w(TAG, "Upstream failed: $host ${e.message}")
            writeSimple(output, 502, "Bad Gateway", "text/plain", (e.message ?: "upstream error").toByteArray())
            return
        }

        upstream.use { response ->
            val head = StringBuilder()
            head.append("HTTP/1.1 ").append(response.code).append(' ').append(reasonFor(response.code)).append("\r\n")
            for ((name, value) in response.headers) {
                if (name.lowercase() in DROPPED_RESPONSE_HEADERS) continue
                head.append(name).append(": ").append(value.replace("\r", "").replace("\n", "")).append("\r\n")
            }
            head.append("Cache-Control: no-store\r\n")
            head.append("X-Tubio-Final-Url: ").append(response.request.url.toString()).append("\r\n")
            val source = response.body
            if (request.method == "HEAD" || source == null) {
                head.append("Content-Length: 0\r\nConnection: keep-alive\r\n\r\n")
                output.write(head.toString().toByteArray(Charsets.ISO_8859_1))
                return
            }
            head.append("Transfer-Encoding: chunked\r\nConnection: keep-alive\r\n\r\n")
            output.write(head.toString().toByteArray(Charsets.ISO_8859_1))
            output.flush()

            // Pass bytes through as they arrive: the SABR reader in the page processes the stream progressively.
            val stream = source.byteStream()
            val buffer = ByteArray(64 * 1024)
            while (true) {
                val n = stream.read(buffer)
                if (n == -1) break
                if (n == 0) continue
                output.write(Integer.toHexString(n).toByteArray(Charsets.ISO_8859_1))
                output.write(CRLF)
                output.write(buffer, 0, n)
                output.write(CRLF)
                output.flush()
            }
            output.write(LAST_CHUNK)
        }
    }

    private fun isAllowedHost(host: String): Boolean =
        ALLOWED_HOST_SUFFIXES.any { host == it.removePrefix(".") || host.endsWith(it) }

    private fun writeSimple(output: OutputStream, code: Int, reason: String, type: String, body: ByteArray) {
        val head = "HTTP/1.1 $code $reason\r\nContent-Type: $type\r\nContent-Length: ${body.size}\r\n" +
            "Cache-Control: no-store\r\nConnection: keep-alive\r\n\r\n"
        output.write(head.toByteArray(Charsets.ISO_8859_1))
        output.write(body)
    }

    private fun mimeFor(path: String): String = when (path.substringAfterLast('.', "").lowercase()) {
        "html" -> "text/html; charset=utf-8"
        "js", "mjs" -> "text/javascript; charset=utf-8"
        "css" -> "text/css; charset=utf-8"
        "svg" -> "image/svg+xml"
        "png" -> "image/png"
        "jpg", "jpeg" -> "image/jpeg"
        "webp" -> "image/webp"
        "json" -> "application/json"
        "woff2" -> "font/woff2"
        "wasm" -> "application/wasm"
        else -> "application/octet-stream"
    }

    private fun reasonFor(code: Int): String = when (code) {
        200 -> "OK"
        204 -> "No Content"
        206 -> "Partial Content"
        301, 302, 303, 307, 308 -> "Redirect"
        400 -> "Bad Request"
        401 -> "Unauthorized"
        403 -> "Forbidden"
        404 -> "Not Found"
        416 -> "Range Not Satisfiable"
        429 -> "Too Many Requests"
        else -> if (code >= 500) "Server Error" else "Status"
    }

    companion object {
        private const val TAG = "TubioServer"
        const val PROXY_PREFIX = "/__p/"
        const val SECRET_HEADER = "x-tubio-key"
        const val TUNNEL_HEADER = "x-tubio-headers"
        const val SECRET_PLACEHOLDER = "__TUBIO_PROXY_KEY__"
        private const val MAX_HEAD_BYTES = 64 * 1024
        private const val MAX_BODY_BYTES = 8 * 1024 * 1024
        private val CRLF = "\r\n".toByteArray(Charsets.ISO_8859_1)
        private val LAST_CHUNK = "0\r\n\r\n".toByteArray(Charsets.ISO_8859_1)
        private const val DEFAULT_UA =
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"

        private val ALLOWED_HOST_SUFFIXES = listOf(
            ".youtube.com",
            ".googlevideo.com",
            ".googleapis.com",
            ".google.com",
            ".ytimg.com",
            ".ggpht.com",
            ".googleusercontent.com",
            ".youtube-nocookie.com",
            ".lrclib.net",
            ".sponsor.ajay.app"
        )

        // Hop-by-hop and loopback-only headers never go upstream. Accept-Encoding is left to OkHttp so it can
        // decompress transparently.
        private val DROPPED_REQUEST_HEADERS = setOf(
            "host", "connection", "content-length", "transfer-encoding", "accept-encoding",
            "keep-alive", "upgrade", "proxy-connection", SECRET_HEADER, TUNNEL_HEADER
        )

        private val DROPPED_RESPONSE_HEADERS = setOf(
            "connection", "content-length", "transfer-encoding", "content-encoding", "keep-alive",
            "set-cookie", "alt-svc", "strict-transport-security", "access-control-allow-origin",
            "access-control-allow-credentials", "access-control-allow-headers", "access-control-allow-methods",
            "access-control-expose-headers", "content-security-policy", "cache-control",
            "cross-origin-resource-policy", "cross-origin-opener-policy", "report-to", "nel"
        )
    }
}
