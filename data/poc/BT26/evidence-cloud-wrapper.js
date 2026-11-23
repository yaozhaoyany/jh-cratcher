define("api/cloud.js", function(require, module, exports, window, document, frames, self, location, navigator, localStorage, history, Caches, screen, alert, confirm, prompt, XMLHttpRequest, WebSocket, Reporter, webkit, WeixinJSCore) {
    "use strict";
    var t = require("../@babel/runtime/helpers/regeneratorRuntime")
      , e = require("../@babel/runtime/helpers/asyncToGenerator")
      , a = require("../utils/util.js")
      , o = (require("./request"),
    function() {
        var a = e(t().mark((function e(a, o) {
            var n, r;
            return t().wrap((function(t) {
                for (; ; )
                    switch (t.prev = t.next) {
                    case 0:
                        return t.prev = 0,
                        t.next = 1,
                        wx.cloud.callFunction({
                            name: a,
                            data: o
                        });
                    case 1:
                        return n = t.sent,
                        t.abrupt("return", n);
                    case 2:
                        throw t.prev = 2,
                        r = t.catch(0),
                        wx.hideLoading(),
                        r;
                    case 3:
                    case "end":
                        return t.stop()
                    }
            }
            ), e, null, [[0, 2]])
        }
        )));
        return function(t, e) {
            return a.apply(this, arguments)
        }
    }());
    function n(t, e, o) {
        t = t.toLowerCase();
        var n = {};
        return getApp().globalData.jwt && (n.Authorization = "Bearer " + getApp().globalData.jwt),
        getApp().globalData.inFinChat && (n["Client-Agent"] = "applet/".concat(getApp().globalData.appId, "/").concat(getApp().globalData.version || "devtools", "/").concat(getApp().globalData.hostApp)),
        o.loading && wx.showLoading({
            title: "加载中"
        }),
        new Promise((function(r, l) {
            wx.request({
                url: a.apiHost() + e,
                method: t,
                data: "get" === t ? o.data : JSON.stringify(o.data),
                header: n,
                success: function(t) {
                    wx.hideLoading(),
                    o.showFailToast && a.errorMsg(t) ? o.failCall && o.failCall(t) : (t.header = a.toLower(t.header),
                    r(t))
                },
                fail: function(n) {
                    console.error("[Error][cloud][wx.request fail]", {
                        url: a.apiHost() + e,
                        method: t,
                        err: n
                    }),
                    o.showFailToast && a.requestFail(null, e, n),
                    l(n)
                },
                complete: function() {
                    o.completeCall && o.completeCall()
                }
            })
        }
        ))
    }
    module.exports = {
        cloudRequest: function() {
            var t = arguments.length > 0 && void 0 !== arguments[0] ? arguments[0] : {}
              , e = arguments.length > 1 ? arguments[1] : void 0
              , r = arguments.length > 2 ? arguments[2] : void 0
              , l = arguments.length > 3 && void 0 !== arguments[3] ? arguments[3] : "get"
              , i = arguments.length > 4 && void 0 !== arguments[4] && arguments[4]
              , s = arguments.length > 5 && void 0 !== arguments[5] ? arguments[5] : null;
            return l = l.toLowerCase(),
            console.log("[CloudRequest Start] ".concat(e || r), {
                params: t,
                method: l
            }),
            !1 !== i && wx.showLoading({
                title: "加载中"
            }),
            new Promise((function(c, d) {
                var u = function(t) {
                    console.error("[CloudRequest Error] ".concat(e || r), t),
                    wx.hideLoading(),
                    s && s(t),
                    d(t)
                };
                if ("testing" === a.getEnv() && getApp().globalData.inFinChat)
                    n(l, r, {
                        data: t,
                        loading: i,
                        failCall: s
                    }).then((function(t) {
                        if (!1 !== i && (wx.hideToast(),
                        wx.hideLoading()),
                        t.data) {
                            var e = {
                                result: {
                                    header: t.header,
                                    data: t.data
                                }
                            };
                            c(e)
                        } else
                            c(null)
                    }
                    )).catch(u);
                else
                    try {
                        ft.encrypt({
                            data: JSON.stringify(t),
                            success: function(t) {
                                console.log("encrypt_params", t),
                                n(l, r, {
                                    data: {
                                        raw_data: t.data
                                    },
                                    loading: i,
                                    failCall: s
                                }).then((function(t) {
                                    console.log("raw_data", t.data.raw_data);
                                    var e = t.data.raw_data;
                                    ft.decode({
                                        data: e,
                                        success: function(e) {
                                            if (console.log("decode_res", e),
                                            !1 !== i && (wx.hideToast(),
                                            wx.hideLoading()),
                                            e.data) {
                                                var a = {
                                                    result: {
                                                        header: t.header,
                                                        data: JSON.parse(e.data)
                                                    }
                                                };
                                                c(a)
                                            } else
                                                d(e)
                                        }
                                    })
                                }
                                ))
                            },
                            fail: function() {
                                if (getApp().globalData.devtools) {
                                    var n = a._9s7fcd();
                                    (n = Object.assign(n, t)).token = getApp().globalData.jwt,
                                    n.env = a.getEnv(),
                                    "custom" === a.getEnv() && (n.customApiHost = wx.getStorageSync("custom_apiHost")),
                                    o(e, n).then((function(t) {
                                        !1 !== i && (wx.hideToast(),
                                        wx.hideLoading()),
                                        c(t)
                                    }
                                    )).catch(u)
                                }
                            }
                        })
                    } catch (n) {
                        var g = a._9s7fcd();
                        (g = Object.assign(g, t)).token = getApp().globalData.jwt,
                        g.env = a.getEnv(),
                        "custom" === a.getEnv() && (g.customApiHost = wx.getStorageSync("custom_apiHost"),
                        console.log("cloudData.customApiHost", g.customApiHost)),
                        o(e, g).then((function(t) {
                            !1 !== i && (wx.hideToast(),
                            wx.hideLoading()),
                            c(t)
                        }
                        )).catch(u)
                    }
            }
            ))
        }
    };
}, {
    isPage: false,
    isComponent: false,
    currentFile: 'api/cloud.js'
});
;__wxRoute = undefined;
__wxRouteBegin = undefined;
__wxAppCurrentFile__ = undefined;