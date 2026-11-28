package org.fossify.musicplayer.fragments

import android.annotation.SuppressLint
import android.content.Context
import android.graphics.Bitmap
import android.graphics.Color
import android.util.AttributeSet
import android.view.View
import android.view.ViewGroup
import android.webkit.JavascriptInterface
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import org.fossify.commons.activities.BaseSimpleActivity
import org.json.JSONObject
import org.fossify.musicplayer.activities.MainActivity
import org.fossify.musicplayer.activities.SimpleActivity
import org.fossify.musicplayer.databinding.FragmentStatsBinding
import org.fossify.musicplayer.extensions.viewBinding
import org.fossify.musicplayer.helpers.ScrobbleStore
import java.io.ByteArrayInputStream

/**
 * "Stats" tab: the MineFM interface (bundled in assets/stats) running inside a WebView, fed
 * directly with the scrobbles JSON produced by [ScrobbleStore]. Everything is local: requests
 * to the fake host below are answered by the app itself and any other host is blocked.
 */
class StatsFragment(context: Context, attributeSet: AttributeSet) : MyViewPagerFragment(context, attributeSet) {
    private val binding by viewBinding(FragmentStatsBinding::bind)
    private val store = ScrobbleStore.getInstance(context)

    private var activity: BaseSimpleActivity? = null
    private var pageLoaded = false
    private var loadedVersion = -1L
    private var pendingQuery = ""

    @SuppressLint("SetJavaScriptEnabled")
    override fun setupFragment(activity: BaseSimpleActivity) {
        this.activity = activity
        if (webView.tag == null) {
            webView.tag = "ready"
            webView.apply {
                setBackgroundColor(Color.parseColor(BACKGROUND_COLOR))
                overScrollMode = View.OVER_SCROLL_NEVER
                settings.apply {
                    javaScriptEnabled = true
                    allowFileAccess = false
                    allowContentAccess = false
                    setSupportZoom(false)
                    builtInZoomControls = false
                    textZoom = 100
                }

                addJavascriptInterface(Bridge(), "Android")
                webViewClient = LocalClient()
                loadUrl("$HOST/")
            }
        } else {
            refreshIfStale()
        }
    }

    /** Reloads the charts in case new scrobbles were registered since the last time. */
    fun refreshIfStale() {
        if (pageLoaded && loadedVersion != store.version) {
            reloadNow()
        }
    }

    fun reloadNow() {
        if (!pageLoaded) return
        loadedVersion = store.version
        webView.evaluateJavascript("window.MineFM && window.MineFM.reload()", null)
    }

    override fun finishActMode() {}

    override fun onSearchQueryChanged(text: String) {
        pendingQuery = text
        if (pageLoaded) {
            webView.evaluateJavascript("window.MineFM && window.MineFM.search(${JSONObject.quote(text)})", null)
        }
    }

    override fun onSearchClosed() {
        onSearchQueryChanged("")
    }

    override fun onSortOpen(activity: SimpleActivity) {}

    override fun setupColors(textColor: Int, adjustedPrimaryColor: Int) {}

    private val webView: WebView get() = binding.statsWebview

    private inner class Bridge {
        @JavascriptInterface
        fun importJson() {
            post { (activity as? MainActivity)?.pickScrobblesToImport() }
        }

        @JavascriptInterface
        fun exportJson() {
            post { (activity as? MainActivity)?.saveScrobblesAs(store.exportFileName()) }
        }

        /** Stops the ViewPager from changing tabs while the user scrolls a horizontal chart. */
        @JavascriptInterface
        fun lockSwipe(lock: Boolean) {
            post {
                var parent = webView.parent
                while (parent != null) {
                    parent.requestDisallowInterceptTouchEvent(lock)
                    parent = (parent as? ViewGroup)?.parent
                }
            }
        }
    }

    private inner class LocalClient : WebViewClient() {
        override fun onPageStarted(view: WebView?, url: String?, favicon: Bitmap?) {
            pageLoaded = false
        }

        override fun onPageFinished(view: WebView?, url: String?) {
            pageLoaded = true
            loadedVersion = store.version
            if (pendingQuery.isNotEmpty()) {
                onSearchQueryChanged(pendingQuery)
            }
        }

        override fun shouldOverrideUrlLoading(view: WebView?, request: WebResourceRequest?) = true

        override fun shouldInterceptRequest(view: WebView?, request: WebResourceRequest?): WebResourceResponse? {
            val url = request?.url ?: return notFound()
            if (url.host != HOST_NAME) {
                return notFound() // the stats screen never touches the network
            }

            return try {
                when (val path = url.path.orEmpty()) {
                    "", "/" -> asset("index.html", "text/html")
                    "/api/scrobbles" -> WebResourceResponse(
                        "application/json", "utf-8", 200, "OK",
                        mapOf("Cache-Control" to "no-store"),
                        ByteArrayInputStream(store.readBytes())
                    )

                    else -> asset(path.removePrefix("/"), mimeFor(path))
                }
            } catch (e: Exception) {
                notFound()
            }
        }

        private fun asset(path: String, mime: String): WebResourceResponse {
            val stream = context.assets.open("stats/$path")
            return WebResourceResponse(mime, "utf-8", stream)
        }

        private fun notFound() = WebResourceResponse("text/plain", "utf-8", 404, "Not Found", emptyMap(), ByteArrayInputStream(ByteArray(0)))

        private fun mimeFor(path: String) = when (path.substringAfterLast('.', "")) {
            "css" -> "text/css"
            "js" -> "application/javascript"
            "html" -> "text/html"
            "svg" -> "image/svg+xml"
            "woff2" -> "font/woff2"
            "woff" -> "font/woff"
            "ttf" -> "font/ttf"
            "png" -> "image/png"
            else -> "application/octet-stream"
        }
    }

    private companion object {
        const val HOST_NAME = "appassets.androidplatform.net"
        const val HOST = "https://$HOST_NAME"
        const val BACKGROUND_COLOR = "#0a0c0f"
    }
}
