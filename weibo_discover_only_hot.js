/**
 * 微博双功能净化脚本：
 * 1. 首页「关注 / 最新微博」：仅删严格标记的广告，强制保护自己发的微博不被误伤
 * 2. 发现页：仅保留搜索框与微博热搜（过滤热搜内商业推广词条），放行正常搜索与完整热搜榜
 */

const url = ($request && $request.url) || "";
const body = $response && $response.body;

if (!body) {
  $done({});
} else {
  try {
    const obj = JSON.parse(body);

    // ================= 一、首页「关注 / 最新微博」安全去广告 =================
    const isHomeFollow =
      url.includes("/groups/timeline") ||
      url.includes("/statuses/friends_timeline") ||
      url.includes("/statuses/unread_friends_timeline") ||
      url.includes("/statuses/friends/timeline") ||
      /\/statuses\/container_timeline(_unread)?(\?|$)/.test(url);

    if (isHomeFollow) {
      cleanHomeFollowFeed(obj);
      $done({ body: JSON.stringify(obj) });
    }

    // ================= 二、发现页仅保留搜索框与微博热搜 =================
    else if (url.includes("/search/finder")) {
      if (obj.channelInfo) {
        if (Array.isArray(obj.channelInfo.channels)) {
          const discoverCh = obj.channelInfo.channels.find(
            (c) =>
              c &&
              (c.en_name === "discover" ||
                c.key === "discover" ||
                c.name === "发现")
          );
          obj.channelInfo.channels = discoverCh
            ? [discoverCh]
            : obj.channelInfo.channels.slice(0, 1);

          obj.channelInfo.channels.forEach((ch) => {
            if (ch && ch.payload) {
              cleanDiscoverPayload(ch.payload);
            }
          });
        }
        if (Array.isArray(obj.channelInfo.moreChannels)) {
          obj.channelInfo.moreChannels = [];
        }
      }

      if (obj.header || Array.isArray(obj.items)) {
        cleanDiscoverPayload(obj);
      }

      cleanExtraFields(obj);
      $done({ body: JSON.stringify(obj) });
    } else if (url.includes("/search/container_discover")) {
      const isLoadMore =
        /[?&](since_id|max_id|cursor)=[^&]+/.test(url) ||
        /[?&]page=([2-9]|\d{2,})/.test(url);

      if (isLoadMore) {
        obj.items = [];
        cleanExtraFields(obj);
      } else {
        cleanDiscoverPayload(obj);
        cleanExtraFields(obj);
      }
      $done({ body: JSON.stringify(obj) });
    } else if (url.includes("/search/container_timeline")) {
      const isNormalSearch =
        /containerid=100103/.test(url) || /[?&]q=[^&]+/.test(url);
      const isFullHotList = /containerid=106003/.test(url);

      if (isNormalSearch || isFullHotList) {
        $done({});
      } else {
        obj.items = [];
        cleanExtraFields(obj);
        $done({ body: JSON.stringify(obj) });
      }
    } else {
      $done({});
    }
  } catch (e) {
    $done({});
  }
}

// ---------- 首页关注流：只删严格广告，绝不误伤自己的微博 ----------
function cleanHomeFollowFeed(obj) {
  if (!obj || typeof obj !== "object") return;

  if (Array.isArray(obj.advertises)) obj.advertises = [];
  if (Array.isArray(obj.ad)) obj.ad = [];

  if (Array.isArray(obj.statuses)) {
    obj.statuses = obj.statuses.filter((mblog) => !isStrictAdMblog(mblog));
  }

  if (Array.isArray(obj.items)) {
    obj.items = obj.items.filter((item) => !isStrictAdFeedItem(item));
  }
}

function isStrictAdMblog(mblog) {
  if (!mblog || typeof mblog !== "object") return false;

  // 强制保护：自己发的微博带可编辑标记，直接放行
  if (mblog.can_edit === true || mblog.edit_config) return false;

  // 仅拦截官方明确标记为广告的动态
  if (mblog.mblogtype === 1) return true;
  if (mblog.ad_state === 1) return true;
  if (mblog.is_ad === true || mblog.is_ad === 1) return true;

  const typeName = String(mblog.mblogtypename || "").trim();
  if (typeName === "广告" || typeName === "热推") return true;

  if (mblog.promotion && typeof mblog.promotion === "object") {
    const pType = String(
      mblog.promotion.type || mblog.promotion.ad || ""
    ).toLowerCase();
    if (pType === "ad") return true;
    if (mblog.promotion.adtype && Number(mblog.promotion.adtype) > 0) return true;
  }

  return false;
}

function isStrictAdFeedItem(item) {
  if (!item || typeof item !== "object") return false;
  const data = item.data || item;

  if (item.category === "feed" || data.mblog || data.idstr || data.mid) {
    return isStrictAdMblog(data.mblog || data);
  }

  const itemid = String(data.itemid || item.itemid || "").toLowerCase();
  if (
    data.promotion &&
    String(data.promotion.type || "").toLowerCase() === "ad"
  ) {
    return true;
  }
  if (data.is_ad === true || data.ad_state === 1) return true;
  if (itemid.includes("advert") || itemid.includes("ad_")) return true;

  return false;
}

// ---------- 发现页：仅保留热搜 ----------
function cleanDiscoverPayload(payload) {
  if (!payload || typeof payload !== "object") return;

  if (
    payload.header &&
    payload.header.data &&
    Array.isArray(payload.header.data.items)
  ) {
    payload.header.data.items = filterOnlyHotSearch(payload.header.data.items);
  }

  if (Array.isArray(payload.items)) {
    payload.items = filterOnlyHotSearch(payload.items);
  }

  cleanExtraFields(payload);
}

function filterOnlyHotSearch(items) {
  const kept = [];

  for (const item of items) {
    if (!item || typeof item !== "object") continue;

    if (item.category === "group" && Array.isArray(item.items)) {
      const subKept = filterOnlyHotSearch(item.items);
      if (subKept.length > 0) {
        item.items = subKept;
        kept.push(item);
      }
      continue;
    }

    const data = item.data || item;
    if (item.category === "feed" || data.mblog) continue;
    if (data.card_type === 118 || data.card_type === 19 || data.promotion) {
      continue;
    }

    if (data.card_type === 17) {
      cleanHotWordsGroup(data);
      kept.push(item);
      continue;
    }

    if (data.card_type === 11 && Array.isArray(data.card_group)) {
      const isHotContainer =
        isHotSubCard(data) || data.card_group.some((sub) => isHotSubCard(sub));
      if (isHotContainer) {
        data.card_group = data.card_group.filter((sub) => {
          if (
            !sub ||
            sub.promotion ||
            sub.is_ad ||
            sub.card_type === 118 ||
            sub.card_type === 19
          ) {
            return false;
          }
          if (sub.card_type === 17) {
            cleanHotWordsGroup(sub);
            return true;
          }
          return sub.card_type === 4 || isHotSubCard(sub);
        });
        if (data.card_group.length > 0) {
          kept.push(item);
        }
      }
      continue;
    }

    if (isHotSubCard(data) || isHotSubCard(item)) {
      cleanHotWordsGroup(data);
      kept.push(item);
    }
  }

  return kept;
}

function isHotSubCard(node) {
  if (!node || typeof node !== "object") return false;
  if (node.mblog || node.promotion) return false;

  const cardType = node.card_type;
  if (cardType === 17) return true;
  if (cardType === 118 || cardType === 19) return false;

  const itemid = String(node.itemid || node.itemId || "");
  const title = String(node.title || node.desc || node.title_sub || "");

  if (
    /hot_search|realtimehot|finder_hot|hotword|hotsearch/i.test(itemid) &&
    !/icon|banner|advert|tab|feed/i.test(itemid)
  ) {
    return true;
  }

  if (title.includes("微博热搜") || title.includes("更多热搜")) {
    return true;
  }

  return false;
}

function cleanHotWordsGroup(card) {
  if (!card || !Array.isArray(card.group)) return;
  card.group = card.group.filter((w) => {
    if (!w || typeof w !== "object") return false;
    const desc = String(w.desc || w.title || "");
    const scheme = String(w.scheme || "");
    if (desc.includes("更多热搜") || scheme.includes("106003")) return true;

    if (w.promotion || w.is_ad || w.ad_type) return false;
    if (/^(荐|商|广|新商)$/.test(String(w.icon_desc || "").trim())) return false;
    if (String(w.itemid || "").includes("t:51")) return false;
    if (/[?&]is_ad=1/.test(scheme)) return false;

    return true;
  });
}

function cleanExtraFields(obj) {
  if (!obj || typeof obj !== "object") return;
  if (obj.loadedInfo) {
    delete obj.loadedInfo.headers;
    delete obj.loadedInfo.headerBack;
    delete obj.loadedInfo.theme;
  }
  if (obj.pageInfo) {
    delete obj.pageInfo.since_id;
    delete obj.pageInfo.max_id;
    delete obj.pageInfo.next_cursor;
  }
  delete obj.since_id;
  delete obj.max_id;
  delete obj.next_cursor;
  delete obj.bottom_tips;
  delete obj.header_banner;
}
