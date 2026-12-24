/**
 * Shadowrocket 原生微博去广告与净化脚本（单文件零依赖）
 * - 开屏广告清理（兼容 sdkad.php 尾部 OK）
 * - 首页关注/最新/热门流去广告（严格放行自己发的微博）
 * - 评论区 / 详情页 / 转发区去广告（trend、commentAdType、head_cards、荐读/推广卡片）
 * - 发现页仅保留搜索框与微博热搜（过滤热搜商业词条，放行正常搜索与完整热搜榜）
 * - 话题 / 超话 / 热搜页 / cardlist 去广告
 */

const url = ($request && $request.url) || "";
const rawBody = $response && $response.body;

if (!rawBody) {
  $done({});
} else {
  try {
    // 1. 开屏广告接口（部分返回体尾部带 "OK"）
    if (
      url.includes("/ad/preload") ||
      url.includes("/ad/realtime") ||
      url.includes("sdkad.php") ||
      url.includes("wbpullad.lua") ||
      url.includes("/preload/get_ad")
    ) {
      const cleanedSplash = handleSplash(rawBody);
      $done(cleanedSplash ? { body: cleanedSplash } : {});
    } else {
      const obj = JSON.parse(rawBody);
      let tag = "";

      // 2. 发现页仅保留搜索框与热搜
      if (
        url.includes("/search/finder") ||
        url.includes("/search/container_discover") ||
        url.includes("/search/container_timeline")
      ) {
        tag = "discover";
        const modified = handleDiscover(url, obj);
        if (!modified) {
          $done({});
        } else {
          console.log("[WeiboSR] 已净化发现页: " + url.split("?")[0]);
          $done({ body: JSON.stringify(obj) });
        }
      }

      // 3. 帖子详情、评论区、转发区、视频半屏评论
      else if (
        url.includes("/statuses/extend") ||
        url.includes("/statuses/container_detail") ||
        url.includes("/comments/mix_comments") ||
        url.includes("/comments/build_comments") ||
        url.includes("/statuses/repost_timeline") ||
        url.includes("/video/comment_half_screen")
      ) {
        tag = "detail_comment";
        handleDetailAndComment(obj);
        console.log("[WeiboSR] 已清理详情/评论区广告: " + url.split("?")[0]);
        $done({ body: JSON.stringify(obj) });
      }

      // 4. 首页关注 / 最新微博 / 热门流 / 话题 / 超话 / 热搜页 / cardlist
      else {
        tag = "feed";
        handleFeedAndCards(obj);
        console.log("[WeiboSR] 已清理信息流广告: " + url.split("?")[0]);
        $done({ body: JSON.stringify(obj) });
      }
    }
  } catch (e) {
    console.log("[WeiboSR] 解析跳过: " + String(e));
    $done({});
  }
}

// ==================== 1. 开屏广告 ====================
function handleSplash(body) {
  let suffix = "";
  let jsonStr = body;
  if (body.endsWith("OK")) {
    suffix = "OK";
    jsonStr = body.slice(0, -2);
  }
  const obj = JSON.parse(jsonStr);
  if (Array.isArray(obj.ads)) obj.ads = [];
  if (Array.isArray(obj.ad_list)) obj.ad_list = [];
  if (obj.cached_ad && Array.isArray(obj.cached_ad.ads)) {
    obj.cached_ad.ads = [];
  }
  if (obj.data && typeof obj.data === "object") {
    if (Array.isArray(obj.data.ad_list)) obj.data.ad_list = [];
    if (Array.isArray(obj.data.ads)) obj.data.ads = [];
    if (obj.data.cached_ad && Array.isArray(obj.data.cached_ad.ads)) {
      obj.data.cached_ad.ads = [];
    }
  }
  if (typeof obj.show_push_splash_ad !== "undefined") {
    obj.show_push_splash_ad = false;
  }
  if (typeof obj.background_delay_display_time !== "undefined") {
    obj.background_delay_display_time = 604800;
  }
  if (typeof obj.lastAdShow_ms !== "undefined") {
    obj.lastAdShow_ms = 86400000;
  }
  if (typeof obj.realtime_ad_video_stall_time !== "undefined") {
    obj.realtime_ad_video_stall_time = 0;
  }
  if (typeof obj.realtime_ad_timeout_duration !== "undefined") {
    obj.realtime_ad_timeout_duration = 0;
  }
  console.log("[WeiboSR] 已清理开屏广告缓存");
  return JSON.stringify(obj) + suffix;
}

// ==================== 2. 首页与通用信息流 ====================
function isOwnMblog(m) {
  if (!m || typeof m !== "object") return false;
  return m.can_edit === true || Boolean(m.edit_config);
}

function isAdMblog(m) {
  if (!m || typeof m !== "object") return false;
  // 最高优先级保护：自己发的微博绝不拦截
  if (isOwnMblog(m)) return false;

  if (m.mblogtype === 1) return true;
  if (m.ad_state === 1) return true;
  if (m.is_ad === true || m.is_ad === 1) return true;
  if (m.readtimetype === "adMblog") return true;

  const typeName = String(m.mblogtypename || "").trim();
  if (
    typeName === "广告" ||
    typeName === "热推" ||
    typeName.includes("广告") ||
    typeName.includes("热推") ||
    typeName.includes("商业推广")
  ) {
    return true;
  }

  if (m.promotion && typeof m.promotion === "object") {
    const pType = String(m.promotion.type || "").toLowerCase();
    if (
      pType === "ad" ||
      pType === "hongbao" ||
      Number(m.promotion.adtype) > 0 ||
      Boolean(m.promotion.monitor_url) ||
      Boolean(m.promotion.ad)
    ) {
      return true;
    }
  }

  if (m.page_info && m.page_info.type === "ad") return true;
  return false;
}

function isAdCardNode(node) {
  if (!node || typeof node !== "object") return false;
  if (node.type === "trend") return true;
  if (node.commentAdType || node.adType) return true;
  if (node.ad_state === 1 || node.is_ad === true || node.is_ad === 1) {
    return true;
  }
  if (node.card_type === 118 || node.card_type === 19) return true;

  const itemid = String(node.itemid || node.itemId || "");
  if (
    itemid.includes("c_type:51") ||
    itemid.includes("t:51") ||
    /advert|comment_ad|ad_card|_ad\b|sponsor|hongbao/i.test(itemid)
  ) {
    return true;
  }

  if (node.promotion && typeof node.promotion === "object") {
    return true;
  }

  return false;
}

function filterFeedItems(items) {
  const result = [];
  for (const item of items) {
    if (!item || typeof item !== "object") continue;

    if (item.type === "trend" || item.commentAdType || item.adType) continue;

    if (item.category === "group" && Array.isArray(item.items)) {
      const sub = filterFeedItems(item.items);
      if (sub.length > 0) {
        item.items = sub;
        result.push(item);
      }
      continue;
    }

    const data = item.data || item;
    if (item.category === "feed" || data.mblog || data.mid || data.idstr) {
      const m = data.mblog || data;
      if (isAdMblog(m)) continue;
      result.push(item);
      continue;
    }

    if (isAdCardNode(item) || isAdCardNode(data)) continue;

    if (Array.isArray(data.card_group)) {
      data.card_group = filterCards(data.card_group);
      if (data.card_group.length === 0) continue;
    }

    result.push(item);
  }
  return result;
}

function filterCards(cards) {
  const result = [];
  for (const c of cards) {
    if (!c || typeof c !== "object") continue;
    if (c.mblog) {
      if (isAdMblog(c.mblog)) continue;
      result.push(c);
      continue;
    }
    if (isAdCardNode(c)) continue;
    if (Array.isArray(c.card_group)) {
      c.card_group = filterCards(c.card_group);
      if (c.card_group.length === 0) continue;
    }
    result.push(c);
  }
  return result;
}

function handleFeedAndCards(obj) {
  if (!obj || typeof obj !== "object") return;
  if (Array.isArray(obj.ad)) obj.ad = [];
  if (Array.isArray(obj.advertises)) obj.advertises = [];
  if (Array.isArray(obj.trends)) obj.trends = [];
  if (Array.isArray(obj.interval_cards)) obj.interval_cards = [];
  delete obj.top_card;

  if (Array.isArray(obj.statuses)) {
    obj.statuses = obj.statuses.filter((m) => !isAdMblog(m));
  }
  if (Array.isArray(obj.items)) {
    obj.items = filterFeedItems(obj.items);
  }
  if (Array.isArray(obj.cards)) {
    obj.cards = filterCards(obj.cards);
  }
}

// ==================== 3. 帖子详情、评论区与转发区 ====================
function handleDetailAndComment(obj) {
  if (!obj || typeof obj !== "object") return;

  // statuses/extend 常见正文下方好物/推广横幅
  if (Array.isArray(obj.head_cards)) obj.head_cards = [];
  if (Array.isArray(obj.header_cards)) obj.header_cards = [];
  if (Array.isArray(obj.advertises)) obj.advertises = [];
  if (Array.isArray(obj.ad)) obj.ad = [];
  if (Array.isArray(obj.trends)) obj.trends = [];
  delete obj.trend;
  delete obj.reward_info;
  delete obj.vip_tip;

  // container_detail / container_detail_comment / container_detail_mix / forward
  if (Array.isArray(obj.items)) {
    obj.items = filterCommentItems(obj.items);
  }

  // mix_comments / build_comments
  if (Array.isArray(obj.datas)) {
    obj.datas = obj.datas.filter((d) => {
      if (!d || typeof d !== "object") return false;
      if (d.type === 1 || d.type === "trend") return false;
      if (d.adType || d.commentAdType) return false;
      if (d.data && isAdCardNode(d.data)) return false;
      if (d.data && d.data.mblog && isAdMblog(d.data.mblog)) return false;
      return true;
    });
  }

  if (Array.isArray(obj.root_comments)) {
    obj.root_comments = obj.root_comments.filter((c) => {
      if (!c || typeof c !== "object") return false;
      return !isAdCardNode(c);
    });
  }

  if (Array.isArray(obj.reposts)) {
    obj.reposts = obj.reposts.filter((r) => !isAdMblog(r));
  }
}

function filterCommentItems(items) {
  const result = [];
  for (const item of items) {
    if (!item || typeof item !== "object") continue;

    // 评论区最常见的两种新版广告：type === "trend" 与 commentAdType
    if (item.type === "trend") continue;
    if (item.commentAdType || item.adType) continue;

    if (item.category === "group" && Array.isArray(item.items)) {
      const sub = filterCommentItems(item.items);
      if (sub.length > 0) {
        item.items = sub;
        result.push(item);
      }
      continue;
    }

    const data = item.data || item;
    if (isAdCardNode(item) || isAdCardNode(data)) continue;

    // 评论区插入的「荐读 / 相关推荐 / 广告卡片」多为 category === "card"
    if (item.category === "card") {
      const titleText = String(
        (data.title && (data.title.text || data.title)) ||
          data.desc ||
          data.adType ||
          ""
      );
      if (
        !data.text &&
        (data.card_type ||
          /广告|荐读|相关推荐|博主好物|热推|推荐/.test(titleText))
      ) {
        continue;
      }
    }

    if (data.mblog && isAdMblog(data.mblog)) continue;

    result.push(item);
  }
  return result;
}

// ==================== 4. 发现页仅保留搜索框与热搜 ====================
function handleDiscover(reqUrl, obj) {
  if (reqUrl.includes("/search/finder")) {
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
          if (ch && ch.payload) cleanDiscoverPayload(ch.payload);
        });
      }
      if (Array.isArray(obj.channelInfo.moreChannels)) {
        obj.channelInfo.moreChannels = [];
      }
    }
    if (obj.header || Array.isArray(obj.items)) {
      cleanDiscoverPayload(obj);
    }
    cleanDiscoverExtra(obj);
    return true;
  }

  if (reqUrl.includes("/search/container_discover")) {
    const isLoadMore =
      /[?&](since_id|max_id|cursor)=[^&]+/.test(reqUrl) ||
      /[?&]page=([2-9]|\d{2,})/.test(reqUrl);
    if (isLoadMore) {
      obj.items = [];
    } else {
      cleanDiscoverPayload(obj);
    }
    cleanDiscoverExtra(obj);
    return true;
  }

  if (reqUrl.includes("/search/container_timeline")) {
    const isNormalSearch =
      /containerid=100103/.test(reqUrl) || /[?&]q=[^&]+/.test(reqUrl);
    const isFullHotList = /containerid=106003/.test(reqUrl);
    if (isNormalSearch || isFullHotList) {
      // 完整热搜榜与正常搜索仅去商业广告词条，不清空结果
      handleFeedAndCards(obj);
      return true;
    }
    obj.items = [];
    cleanDiscoverExtra(obj);
    return true;
  }

  return false;
}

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
  cleanDiscoverExtra(payload);
}

function filterOnlyHotSearch(items) {
  const kept = [];
  for (const item of items) {
    if (!item || typeof item !== "object") continue;

    if (item.category === "group" && Array.isArray(item.items)) {
      const sub = filterOnlyHotSearch(item.items);
      if (sub.length > 0) {
        item.items = sub;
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
      const hasHot =
        isHotSubCard(data) || data.card_group.some((sub) => isHotSubCard(sub));
      if (hasHot) {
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
        if (data.card_group.length > 0) kept.push(item);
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
  if (node.card_type === 17) return true;
  if (node.card_type === 118 || node.card_type === 19) return false;

  const itemid = String(node.itemid || node.itemId || "");
  const title = String(node.title || node.desc || node.title_sub || "");

  if (
    /hot_search|realtimehot|finder_hot|hotword|hotsearch/i.test(itemid) &&
    !/icon|banner|advert|tab|feed/i.test(itemid)
  ) {
    return true;
  }
  return title.includes("微博热搜") || title.includes("更多热搜");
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
    const itemid = String(w.itemid || "");
    if (itemid.includes("t:51") || itemid.includes("c_type:51")) return false;
    if (/[?&]is_ad=1/.test(scheme)) return false;
    return true;
  });
}

function cleanDiscoverExtra(obj) {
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
