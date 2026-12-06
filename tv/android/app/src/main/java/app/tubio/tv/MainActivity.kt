package app.tubio.tv

import android.annotation.SuppressLint
import android.os.Bundle
import android.util.Log
import android.view.KeyEvent
import android.view.View
import android.view.WindowManager
import android.webkit.ConsoleMessage
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.activity.ComponentActivity
import androidx.activity.OnBackPressedCallback
import java.io.File
import java.security.SecureRandom

/**
 * Hosts the Tubio web interface full screen. The page comes from [LocalServer] on loopback; [NativeBridge] provides
 * storage and token encryption. Back and the media keys are forwarded to the page, which decides what they do.
 */
class MainActivity : ComponentActivity() {
    private lateinit var webView: WebView
    private lateinit var server: LocalServer
    private lateinit var bridge: NativeBridge

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)

        val secret = ByteArray(24).also { SecureRandom().nextBytes(it) }.joinToString("") { "%02x".format(it) }
        server = LocalServer(assets, secret)
        val port = server.start(PREFERRED_PORT)

        bridge = NativeBridge(this, File(filesDir, "tubio.db")) { moveTaskToBack(true) }

        if (BuildConfig.DEBUG) WebView.setWebContentsDebuggingEnabled(true)

        webView = WebView(this).apply {
            setBackgroundColor(0xFF050505.toInt())
            isFocusable = true
            isFocusableInTouchMode = true
            overScrollMode = View.OVER_SCROLL_NEVER
            isVerticalScrollBarEnabled = false
            isHorizontalScrollBarEnabled = false
            settings.apply {
                javaScriptEnabled = true
                domStorageEnabled = true
                databaseEnabled = true
                mediaPlaybackRequiresUserGesture = false
                // Honour the page's viewport width (1280 CSS px) instead of the TV's density-scaled width.
                useWideViewPort = true
                loadWithOverviewMode = true
                setSupportZoom(false)
                builtInZoomControls = false
                displayZoomControls = false
                cacheMode = WebSettings.LOAD_DEFAULT
                allowFileAccess = false
                allowContentAccess = false
                mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
                userAgentString = "$userAgentString TubioTV/${BuildConfig.VERSION_NAME}"
            }
            addJavascriptInterface(bridge, "TubioNative")
            webChromeClient = object : WebChromeClient() {
                override fun onConsoleMessage(message: ConsoleMessage): Boolean {
                    Log.println(
                        when (message.messageLevel()) {
                            ConsoleMessage.MessageLevel.ERROR -> Log.ERROR
                            ConsoleMessage.MessageLevel.WARNING -> Log.WARN
                            else -> Log.INFO
                        },
                        "TubioWeb",
                        "${message.message()} (${message.sourceId()}:${message.lineNumber()})"
                    )
                    return true
                }
            }
            webViewClient = object : WebViewClient() {
                override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                    // The app never navigates away from its own page.
                    return request.url.host != "127.0.0.1"
                }
            }
        }
        setContentView(webView)
        webView.requestFocus()

        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                // The page closes its top-most layer, or asks native to leave when there's none.
                webView.evaluateJavascript(
                    "(function(){try{return window.__tubioBack ? String(window.__tubioBack()) : 'false'}catch(e){return 'false'}})()"
                ) { handled ->
                    if (handled != "\"true\"") moveTaskToBack(true)
                }
            }
        })

        webView.loadUrl("http://127.0.0.1:$port/index.html")
    }

    override fun dispatchKeyEvent(event: KeyEvent): Boolean {
        val key = MEDIA_KEYS[event.keyCode]
        if (key != null) {
            if (event.action == KeyEvent.ACTION_DOWN && event.repeatCount == 0) {
                webView.evaluateJavascript(
                    "window.dispatchEvent(new CustomEvent('tubio-media-key',{detail:'$key'}))",
                    null
                )
            }
            return true
        }
        return super.dispatchKeyEvent(event)
    }

    override fun onPause() {
        super.onPause()
        webView.evaluateJavascript("window.dispatchEvent(new Event('tubio-pause'))", null)
    }

    override fun onDestroy() {
        webView.destroy()
        server.stop()
        bridge.close()
        super.onDestroy()
    }

    companion object {
        private const val PREFERRED_PORT = 47613
        private val MEDIA_KEYS = mapOf(
            KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE to "playpause",
            KeyEvent.KEYCODE_MEDIA_PLAY to "play",
            KeyEvent.KEYCODE_MEDIA_PAUSE to "pause",
            KeyEvent.KEYCODE_MEDIA_NEXT to "next",
            KeyEvent.KEYCODE_MEDIA_PREVIOUS to "previous",
            KeyEvent.KEYCODE_MEDIA_FAST_FORWARD to "forward",
            KeyEvent.KEYCODE_MEDIA_REWIND to "rewind",
            KeyEvent.KEYCODE_MEDIA_STOP to "stop"
        )
    }
}
