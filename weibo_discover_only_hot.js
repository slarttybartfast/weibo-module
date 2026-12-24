/**
 * 微博发现页极致净化：仅保留搜索框与微博热搜（过滤热搜内商业推广词条）
 * 放行正常关键词搜索(100103)与完整热搜榜(106003)
 */

const url = ($request && $request.url) || "";
const body = $response && $response.body;

if (!body) {
  $done({});
} else {
  try {
    const obj = JSON.parse(body);

    // 1. 发现页主入口：/2/search/finder
    if (url.includes("/search/finder")) {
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
    }

    // 2. 发现页内容刷新：/2/search/container_discover
    else if (url.includes("/search/container_discover")) {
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
    }

    // 3. 发现页下拉推荐流：/2/search/container_timeline
    else if (url.includes("/search/container_timeline")) {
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

    // 递归处理分组容器，拆掉混在里面的圆标入口、广告横幅和推荐流
    if (item.category === "group" && Array.isArray(item.items)) {
      const subKept = filterOnlyHotSearch(item.items);
      if (subKept.length > 0) {
        item.items = subKept;
        kept.push(item);
      }
      continue;
    }

    // 丢弃所有推荐微博流、广告横幅与圆标活动栏
    const data = item.data || item;
    if (item.category === "feed" || data.mblog) continue;
    if (data.card_type === 118 || data.card_type === 19 || data.promotion) {
      continue;
    }

    // 情况 A：直接是热搜卡片 (card_type: 17)
    if (data.card_type === 17) {
      cleanHotWordsGroup(data);
      kept.push(item);
      continue;
    }

    // 情况 B：复合卡片 (card_type: 11)，只保留热搜卡片及标题/更多入口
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

    // 情况 C：其他明确带热搜标识的独立卡片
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
