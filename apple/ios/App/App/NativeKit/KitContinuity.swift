import Foundation
#if canImport(CoreSpotlight)
import CoreSpotlight
#endif

// MARK: - Handoff (NSUserActivity) and one Spotlight vocabulary for every app
//
// No server, no App Group: Handoff hands the *address of the page the person is on* to their other device
// (or Safari on the Mac). Nothing private travels: only an https address on the app's own host, never a
// query string, and only a short route-looking fragment. The receiving app opens that address inside its own web view.

enum KitContinuity {
    /// `<bundle id>.browsing`, declared in Info.plist `NSUserActivityTypes`.
    static func activityType(bundleID: String) -> String { bundleID + ".browsing" }

    static let defaultDeny = ["token", "secret", "password", "code=", "/share/", "/s/", "/board", "#board"]

    /// The address that may leave this device, or nil. Same host as the app, https, no credentials, no query,
    /// and a fragment only if it looks like a route («#/journey», «#overview»). Paths that name a secret are refused.
    /// `keepQuery` names the few query parameters that are only a route («tab»), with a short simple value; every other parameter is dropped.
    static func safeURL(_ url: URL?, base: URL, deny: [String] = ["token", "secret", "password", "code=", "/share/", "/s/", "/board", "#board"], keepQuery: [String] = []) -> URL? {
        guard let url, var c = URLComponents(url: url, resolvingAgainstBaseURL: false) else { return nil }
        guard c.scheme == "https", let host = c.host, host == base.host else { return nil }
        let kept = (c.queryItems ?? []).filter { item in
            keepQuery.contains(item.name) && (item.value ?? "").count <= 40 && (item.value ?? "").range(of: #"^[A-Za-z0-9_\-]+$"#, options: .regularExpression) != nil
        }
        c.user = nil; c.password = nil; c.query = nil; c.port = nil
        if !kept.isEmpty { c.queryItems = kept }
        if let f = c.fragment {
            let ok = f.count <= 80 && f.range(of: #"^[A-Za-z0-9/_.\-]*$"#, options: .regularExpression) != nil
            if !ok { c.fragment = nil }
        }
        guard let out = c.url else { return nil }
        let lowered = out.absoluteString.lowercased()
        if deny.contains(where: { lowered.contains($0.lowercased()) }) { return nil }
        return out
    }

    /// The activity for the page the person is on; nil when the address is not one that may leave the device.
    static func activity(bundleID: String, title: String, page: URL?, base: URL, deny: [String]? = nil, keepQuery: [String] = []) -> NSUserActivity? {
        guard let url = safeURL(page, base: base, deny: deny ?? defaultDeny, keepQuery: keepQuery) else { return nil }
        let a = NSUserActivity(activityType: activityType(bundleID: bundleID))
        a.title = title
        a.webpageURL = url
        a.isEligibleForHandoff = true
        a.isEligibleForSearch = false
        a.isEligibleForPublicIndexing = false
        return a
    }

    /// A universal link (the site's address tapped in Messages, Mail, Notes…): the page to open in the app's web view.
    /// Only `https` on the app's own host (or its `www.`), only a path that `routes` lists (the ones the site's
    /// apple-app-site-association sends to the app), and of the query only the names that path allows, each with a
    /// short simple value (letters, digits, `_`, `-`). Fragment, credentials, port and every other parameter are dropped.
    static func universalLink(_ activity: NSUserActivity, base: URL, routes: [String: Set<String>]) -> URL? {
        guard activity.activityType == NSUserActivityTypeBrowsingWeb else { return nil }
        return universalLink(activity.webpageURL, base: base, routes: routes)
    }

    static func universalLink(_ url: URL?, base: URL, routes: [String: Set<String>]) -> URL? {
        guard let url, let c = URLComponents(url: url, resolvingAgainstBaseURL: false),
              c.scheme?.lowercased() == "https", let host = c.host?.lowercased(), let own = base.host?.lowercased(),
              host == own || host == "www." + own else { return nil }
        let path = c.path.isEmpty ? "/" : c.path
        guard let allowed = routes[path] else { return nil }
        var seen = Set<String>()
        let kept = (c.queryItems ?? []).filter { item in
            guard allowed.contains(item.name), !seen.contains(item.name), let v = item.value,
                  (1...64).contains(v.count), v.range(of: #"^[A-Za-z0-9_\-]+$"#, options: .regularExpression) != nil else { return false }
            seen.insert(item.name)
            return true
        }
        var out = URLComponents()
        out.scheme = "https"; out.host = own; out.path = path
        if !kept.isEmpty { out.queryItems = kept }
        return out.url
    }

    /// The address a continued activity asks to open: only this app's own type, only a safe address.
    static func incoming(_ activity: NSUserActivity, bundleID: String, base: URL, deny: [String]? = nil, keepQuery: [String] = []) -> URL? {
        guard activity.activityType == activityType(bundleID: bundleID) else { return nil }
        return safeURL(activity.webpageURL, base: base, deny: deny ?? defaultDeny, keepQuery: keepQuery)
    }
}

// MARK: - Spotlight

/// One vocabulary for every app: ids are «shell:<destination>», each domain is replaced whole (so nothing of
/// the previous person or reading stays), and every item expires. Anything private is the caller's to leave out.
enum KitSpotlight {
    struct Entry: Equatable {
        var id: String
        var title: String
        var detail: String
        var keywords: [String] = []
    }

    static let prefix = "shell:"

    /// `shell:<id>` → `<id>`; nil for any other identifier.
    static func routeID(fromUniqueIdentifier uid: String) -> String? {
        guard uid.hasPrefix(prefix), uid.count > prefix.count else { return nil }
        return String(uid.dropFirst(prefix.count))
    }

    #if canImport(CoreSpotlight)
    static func routeID(from activity: NSUserActivity) -> String? {
        guard activity.activityType == CSSearchableItemActionType,
              let uid = activity.userInfo?[CSSearchableItemActivityIdentifier] as? String else { return nil }
        return routeID(fromUniqueIdentifier: uid)
    }

    static func items(_ entries: [Entry], domain: String, appName: String, ttlDays: Int = 14) -> [CSSearchableItem] {
        entries.map { e in
            let a = CSSearchableItemAttributeSet(contentType: .content)
            a.title = e.title
            a.contentDescription = e.detail
            a.keywords = Array(Set([appName] + e.keywords + [e.title]))
            let item = CSSearchableItem(uniqueIdentifier: prefix + e.id, domainIdentifier: domain, attributeSet: a)
            item.expirationDate = Date().addingTimeInterval(TimeInterval(ttlDays) * 24 * 3600)
            return item
        }
    }

    /// The previous list goes first; an empty list clears the domain.
    static func replace(domain: String, appName: String, entries: [Entry]) {
        let index = CSSearchableIndex.default()
        let items = items(entries, domain: domain, appName: appName)
        index.deleteSearchableItems(withDomainIdentifiers: [domain]) { _ in
            if !items.isEmpty { index.indexSearchableItems(items) { _ in } }
        }
    }

    static func clear(domain: String) {
        CSSearchableIndex.default().deleteSearchableItems(withDomainIdentifiers: [domain]) { _ in }
    }
    #endif
}

// MARK: - A calm change of page

import SwiftUI

extension KitMotion {
    /// Page-to-page: a soft cross-fade with a barely-there settle. With Reduce Motion: a plain fade, no movement.
    static func page(reduce: Bool) -> AnyTransition {
        reduce ? .opacity : .opacity.combined(with: .scale(scale: 0.992))
    }
    static let pageAnimation = Animation.easeInOut(duration: 0.22)
}
