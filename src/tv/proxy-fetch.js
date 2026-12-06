/*
 * Tubio TV: routes YouTube traffic through the app's loopback proxy (LocalServer.kt).
 * Inlined as a classic script before any module, so youtubei.js and Shaka capture the wrapped fetch.
 *
 * A WebView can't send User-Agent, Origin, Cookie or Referer, and YouTube's servers don't allow cross-origin reads.
 * Every request to an allowed host goes to /__p/<host>/<path> on our own origin instead, with its original headers
 * tunnelled in x-tubio-headers. The proxy restores them and streams the response back.
 */
;(function () {
  'use strict'
  var KEY = '__TUBIO_PROXY_KEY__'
  var HOSTS = [
    '.youtube.com',
    '.googlevideo.com',
    '.googleapis.com',
    '.google.com',
    '.youtube-nocookie.com',
    '.lrclib.net',
    '.sponsor.ajay.app'
  ]
  var nativeFetch = window.fetch.bind(window)

  function shouldProxy(url) {
    if (url.protocol !== 'https:' || url.origin === location.origin) return false
    var host = url.hostname.toLowerCase()
    for (var i = 0; i < HOSTS.length; i++) {
      var suffix = HOSTS[i]
      if (host === suffix.slice(1) || host.slice(-suffix.length) === suffix) return true
    }
    return false
  }

  function proxyUrl(url) {
    return location.origin + '/__p/' + url.host + url.pathname + url.search
  }

  function tunnelHeaders(map) {
    return encodeURIComponent(JSON.stringify(map))
  }

  function withFinalUrl(response, fallback) {
    var finalUrl = response.headers.get('x-tubio-final-url') || fallback
    try {
      Object.defineProperty(response, 'url', { value: finalUrl })
    } catch {
      /* read-only in some engines: harmless */
    }
    return response
  }

  window.fetch = function (input, init) {
    var rawUrl =
      typeof input === 'string' ? input : input instanceof URL ? input.href : input && input.url
    var url
    try {
      url = new URL(rawUrl, location.href)
    } catch {
      return nativeFetch(input, init)
    }
    if (!shouldProxy(url)) return nativeFetch(input, init)

    init = init || {}
    var request = typeof Request !== 'undefined' && input instanceof Request ? input : null
    var method = (init.method || (request ? request.method : 'GET')).toUpperCase()
    var headerMap = {}
    // A plain Headers object keeps forbidden names (User-Agent…); a Request's don't, so prefer init.headers.
    new Headers(request ? request.headers : undefined).forEach(function (v, k) {
      headerMap[k] = v
    })
    new Headers(init.headers || undefined).forEach(function (v, k) {
      headerMap[k] = v
    })

    var bodyPromise
    if (method === 'GET' || method === 'HEAD') {
      bodyPromise = Promise.resolve(undefined)
    } else if (init.body !== undefined && init.body !== null) {
      // Streaming uploads aren't possible over HTTP/1.1 loopback: buffer stream bodies.
      bodyPromise =
        typeof ReadableStream !== 'undefined' && init.body instanceof ReadableStream
          ? new Response(init.body).arrayBuffer()
          : Promise.resolve(init.body)
    } else if (request) {
      bodyPromise = request.arrayBuffer()
    } else {
      bodyPromise = Promise.resolve(undefined)
    }

    return bodyPromise.then(function (body) {
      var headers = new Headers()
      headers.set('x-tubio-key', KEY)
      headers.set('x-tubio-headers', tunnelHeaders(headerMap))
      if (headerMap['content-type']) headers.set('content-type', headerMap['content-type'])
      return nativeFetch(proxyUrl(url), {
        method: method,
        headers: headers,
        body: body,
        signal: init.signal || (request ? request.signal : undefined),
        cache: 'no-store',
        credentials: 'omit',
        redirect: 'follow'
      }).then(function (response) {
        return withFinalUrl(response, url.href)
      })
    })
  }

  // XHR users (some Shaka paths) get the same treatment.
  var XHR = window.XMLHttpRequest
  if (XHR) {
    var open = XHR.prototype.open
    var setRequestHeader = XHR.prototype.setRequestHeader
    var send = XHR.prototype.send
    XHR.prototype.open = function (method, rawUrl) {
      var url
      try {
        url = new URL(rawUrl, location.href)
      } catch {
        url = null
      }
      this.__tubioProxy = !!(url && shouldProxy(url))
      this.__tubioHeaders = {}
      var args = Array.prototype.slice.call(arguments)
      if (this.__tubioProxy) args[1] = proxyUrl(url)
      return open.apply(this, args)
    }
    XHR.prototype.setRequestHeader = function (name, value) {
      if (this.__tubioProxy) {
        this.__tubioHeaders[String(name).toLowerCase()] = String(value)
        if (String(name).toLowerCase() !== 'content-type') return
      }
      return setRequestHeader.call(this, name, value)
    }
    XHR.prototype.send = function (body) {
      if (this.__tubioProxy) {
        setRequestHeader.call(this, 'x-tubio-key', KEY)
        setRequestHeader.call(this, 'x-tubio-headers', tunnelHeaders(this.__tubioHeaders))
      }
      return send.call(this, body)
    }
  }
})()
