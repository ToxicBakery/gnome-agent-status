import Clutter from 'gi://Clutter';
import Pango from 'gi://Pango';
import St from 'gi://St';

import {
    _,
    connectInteractiveButton,
    createHBox,
    createVBox,
    getSettingStringSafe,
    getSettingStrvSafe,
    setScrollChild,
    setSettingStrvSafe,
} from '../compat.js';
import {
    computeBucketPace,
    formatBucketDisplayLabel,
    formatBucketMetric,
    formatCreditsSummary,
    formatRelativeUpdated,
    formatResetCountdown,
    getActiveAccount,
} from '../format.js';
import {
    CapsuleBar,
    SparklineChart,
    applySeverityClass,
    createFooterRowButton,
} from './widgets.js';

/**
 * Full usage card for one account inside the Provider Drill-Down page.
 *
 * Each signed-in account of a provider gets its own card: full-width capsule bars,
 * `% used`/`% left`, reset countdown, pace pill, 7-day sparkline, and credits.
 * The header pill marks the active account (`Active`) or switches to it (`Make active`).
 */
class AccountCard {
    constructor({isMenuOpen, onMakeActive, onToggleTopBar}) {
        this._isMenuOpen = isMenuOpen;
        this._accountId = '';
        this._isActive = false;
        this._bucketPool = [];

        this.actor = createVBox({
            style_class: 'gas-hero-card',
            x_expand: true,
        });
        this._actorDisposed = false;
        this._destroySigId = this.actor.connect('destroy', () => {
            this._actorDisposed = true;
            this._destroySigId = 0;
        });

        const headerRow = createHBox({
            style_class: 'gas-hero-header-row',
            x_expand: true,
            y_align: Clutter.ActorAlign.CENTER,
        });
        const identityCol = createVBox({
            style_class: 'gas-account-id-col',
            x_expand: true,
            y_align: Clutter.ActorAlign.CENTER,
        });
        this._titleLabel = new St.Label({
            text: '',
            x_align: Clutter.ActorAlign.START,
            y_align: Clutter.ActorAlign.CENTER,
            style_class: 'gas-hero-account-title',
        });
        this._titleLabel.clutter_text.ellipsize = Pango.EllipsizeMode.END;
        this._sourceLabel = new St.Label({
            text: '',
            x_align: Clutter.ActorAlign.START,
            style_class: 'gas-account-source',
            visible: false,
        });
        this._sourceLabel.clutter_text.ellipsize = Pango.EllipsizeMode.END;
        identityCol.add_child(this._titleLabel);
        identityCol.add_child(this._sourceLabel);

        this._tierBadge = new St.Label({
            text: '',
            y_align: Clutter.ActorAlign.CENTER,
            style_class: 'gas-hero-tier-badge',
            visible: false,
        });

        this._activePillLabel = new St.Label({
            text: '',
            y_align: Clutter.ActorAlign.CENTER,
            style_class: 'gas-toggle-pill-text',
        });
        this.activeButton = new St.Button({
            style_class: 'gas-toggle-pill',
            can_focus: true,
            track_hover: true,
            y_align: Clutter.ActorAlign.CENTER,
            accessible_name: _('Make active'),
            child: this._activePillLabel,
            visible: false,
        });
        connectInteractiveButton(this.activeButton, () => {
            if (this._accountId && !this._isActive)
                onMakeActive(this._accountId);
        });

        headerRow.add_child(identityCol);
        headerRow.add_child(this._tierBadge);
        headerRow.add_child(this.activeButton);

        this._bucketsBox = createVBox({
            style_class: 'gas-hero-buckets-box',
            x_expand: true,
        });

        this._sparklineChart = new SparklineChart({
            height: 36,
            isMenuOpen: this._isMenuOpen,
        });

        this._noteLabel = new St.Label({
            text: '',
            style_class: 'gas-hero-empty-note',
            visible: false,
        });
        this._noteLabel.clutter_text.line_wrap = true;

        this._creditsLabel = new St.Label({
            text: '',
            style_class: 'gas-hero-credits',
            visible: false,
        });
        this._creditsLabel.clutter_text.ellipsize = Pango.EllipsizeMode.END;

        this._topBarRow = createHBox({
            style_class: 'gas-account-topbar-row',
            x_expand: true,
            y_align: Clutter.ActorAlign.CENTER,
            visible: false,
        });
        const topBarTitle = new St.Label({
            text: _('Show in top bar'),
            x_expand: true,
            x_align: Clutter.ActorAlign.START,
            y_align: Clutter.ActorAlign.CENTER,
            style_class: 'gas-option-switch-label',
        });
        this._topBarPillLabel = new St.Label({
            text: _('Off'),
            y_align: Clutter.ActorAlign.CENTER,
            style_class: 'gas-toggle-pill-text',
        });
        this.topBarButton = new St.Button({
            style_class: 'gas-toggle-pill',
            can_focus: true,
            track_hover: true,
            y_align: Clutter.ActorAlign.CENTER,
            accessible_name: _('Show in top bar'),
            child: this._topBarPillLabel,
        });
        connectInteractiveButton(this.topBarButton, () => {
            if (this._accountId)
                onToggleTopBar?.(this._accountId);
        });
        this._topBarRow.add_child(topBarTitle);
        this._topBarRow.add_child(this.topBarButton);

        this.actor.add_child(headerRow);
        this.actor.add_child(this._bucketsBox);
        this.actor.add_child(this._sparklineChart.actor);
        this.actor.add_child(this._noteLabel);
        this.actor.add_child(this._creditsLabel);
        this.actor.add_child(this._topBarRow);
    }

    _ensureBucketSlot(index) {
        while (this._bucketPool.length <= index) {
            const block = createVBox({
                style_class: 'gas-hero-bucket-block',
                x_expand: true,
            });
            const titleLabel = new St.Label({
                text: '',
                x_align: Clutter.ActorAlign.START,
                style_class: 'gas-hero-bucket-title',
            });
            const bar = new CapsuleBar({
                height: 6,
                xExpand: true,
                isHero: true,
                isMenuOpen: this._isMenuOpen,
            });
            const captionRow = createHBox({
                style_class: 'gas-hero-caption-row',
                x_expand: true,
                y_align: Clutter.ActorAlign.CENTER,
            });
            const usedCaption = new St.Label({
                text: '',
                x_expand: true,
                x_align: Clutter.ActorAlign.START,
                style_class: 'gas-hero-caption-left',
            });
            const resetCaption = new St.Label({
                text: '',
                x_align: Clutter.ActorAlign.END,
                style_class: 'gas-hero-caption-right',
            });
            captionRow.add_child(usedCaption);
            captionRow.add_child(resetCaption);

            const paceLabel = new St.Label({
                text: '',
                x_align: Clutter.ActorAlign.START,
                style_class: 'gas-hero-pace-pill',
                visible: false,
            });
            paceLabel.clutter_text.ellipsize = Pango.EllipsizeMode.END;

            block.add_child(titleLabel);
            block.add_child(bar.actor);
            block.add_child(captionRow);
            block.add_child(paceLabel);
            this._bucketsBox.add_child(block);
            this._bucketPool.push({
                block,
                titleLabel,
                bar,
                usedCaption,
                resetCaption,
                paceLabel,
            });
        }
        return this._bucketPool[index];
    }

    /**
     * @param {{
     *   account: object|null,
     *   providerDisplayName: string,
     *   tierBadge: string,
     *   isActive: boolean,
     *   showActiveControl: boolean,
     *   showSourceLabel: boolean,
     *   showTopBarToggle: boolean,
     *   isShownInTopBar: boolean,
     *   metricMode: string,
     *   themeId: string,
     *   nowEpoch: number,
     * }} params
     */
    update({
        account,
        providerDisplayName,
        tierBadge,
        isActive,
        showActiveControl,
        showSourceLabel,
        showTopBarToggle,
        isShownInTopBar,
        metricMode,
        themeId,
        nowEpoch,
    }) {
        this._accountId = account?.id || '';
        this._isActive = Boolean(isActive);

        this._titleLabel.set_text(account?.label || account?.id || _('System default'));
        if (showSourceLabel && account?.source_label) {
            this._sourceLabel.set_text(account.source_label);
            this._sourceLabel.show();
        } else {
            this._sourceLabel.hide();
        }

        if (tierBadge) {
            this._tierBadge.set_text(tierBadge);
            this._tierBadge.show();
        } else {
            this._tierBadge.hide();
        }

        // `Active` is a passive marker; `Make active` pins this account for the provider.
        this.activeButton.visible = Boolean(showActiveControl && this._accountId);
        this._activePillLabel.set_text(this._isActive ? _('Active') : _('Make active'));
        this.activeButton.accessible_name = this._isActive ? _('Active') : _('Make active');
        this.activeButton.reactive = !this._isActive;
        this.activeButton.can_focus = !this._isActive;
        if (this._isActive) {
            this.activeButton.add_style_class_name('is-active');
            this.actor.add_style_class_name('is-active-account');
        } else {
            this.activeButton.remove_style_class_name('is-active');
            this.actor.remove_style_class_name('is-active-account');
        }

        const buckets = Array.isArray(account?.buckets) ? account.buckets : [];
        for (let i = 0; i < buckets.length; i++) {
            const b = buckets[i];
            const slot = this._ensureBucketSlot(i);
            const metric = formatBucketMetric(b, metricMode);

            slot.titleLabel.set_text(_(formatBucketDisplayLabel(b)));
            slot.bar.update({
                fillFraction: metric.fillFraction,
                severity: metric.severity,
                themeId,
            });
            slot.usedCaption.set_text(metric.heroCaption);
            slot.resetCaption.set_text(
                formatResetCountdown(b.resets_at_epoch, nowEpoch, {prefix: true, translate: _})
            );
            const pace = computeBucketPace(b, nowEpoch);
            if (pace) {
                slot.paceLabel.set_text(pace.text);
                applySeverityClass(slot.paceLabel, pace.severity);
                slot.paceLabel.show();
            } else {
                slot.paceLabel.hide();
            }
            slot.block.show();
        }
        for (let i = buckets.length; i < this._bucketPool.length; i++)
            this._bucketPool[i].block.hide();
        this._bucketsBox.visible = buckets.length > 0;

        this._sparklineChart.update({
            points: account?.sparkline,
            metricMode,
            themeId,
        });

        let note = '';
        if (buckets.length === 0) {
            note = account?.error ||
                account?.status_note ||
                (account?.state === 'signed_out'
                    ? _('This account is signed out. Click Sign in below to re-authenticate.')
                    : _('Updates when %s runs').replace('%s', providerDisplayName));
        } else if (account?.state === 'passive_cached' && account?.status_note) {
            note = account.status_note;
        }
        if (note) {
            this._noteLabel.set_text(note);
            this._noteLabel.show();
        } else {
            this._noteLabel.hide();
        }

        const creditsText = formatCreditsSummary(account?.credits) ||
            (typeof account?.extra_info === 'string' ? account.extra_info.trim() : '');
        if (creditsText) {
            this._creditsLabel.set_text(creditsText);
            this._creditsLabel.show();
        } else {
            this._creditsLabel.hide();
        }

        this._topBarRow.visible = Boolean(showTopBarToggle && this._accountId);
        this._topBarPillLabel.set_text(isShownInTopBar ? _('On') : _('Off'));
        if (isShownInTopBar)
            this.topBarButton.add_style_class_name('is-active');
        else
            this.topBarButton.remove_style_class_name('is-active');
    }

    /** Visible focus targets of this card, in visual order. */
    getFocusables() {
        const out = [];
        if (this.activeButton.visible && this.activeButton.can_focus)
            out.push(this.activeButton);
        if (this._topBarRow.visible)
            out.push(this.topBarButton);
        return out;
    }

    repaintBars() {
        if (this._actorDisposed)
            return;
        for (const slot of this._bucketPool) {
            if (slot.block.visible)
                slot.bar.repaintIfOpen();
        }
        this._sparklineChart.repaintIfOpen();
    }

    destroy() {
        this._sparklineChart?.destroy();
        for (const slot of this._bucketPool)
            slot.bar?.destroy();
        this._bucketPool = [];

        if (!this._actorDisposed && this.actor && this._destroySigId) {
            try {
                this.actor.disconnect(this._destroySigId);
            } catch (_e) {}
            this._destroySigId = 0;
        }
    }
}

/**
 * Page 2 (`Provider Drill-Down`):
 * - `‹` Back nav + brand icon + provider name + `Updated just now` / relative age
 * - One recessed Account Card for each signed-in account (full-width `6px` capsule bars + `% used`/`% left`
 *   + `Resets in ...` + pace + sparkline + `credits`), with an `Active` / `Make active` pill
 * - `Active account` section with the `System default` choice (only when two or more accounts exist)
 * - `Signed out` section with inline `[Sign in]` terminal button
 */
export class ProviderDetailPage {
    constructor({
        settings = null,
        getIcon,
        isMenuOpen,
        tooltips = null,
        onBack,
        onSelectAccount,
        onSignIn,
        onOpenDashboard,
        onOpenPreferences,
    }) {
        this._settings = settings;
        this._getIcon = getIcon;
        this._isMenuOpen = isMenuOpen;
        this._tooltips = tooltips;
        this._onSelectAccount = onSelectAccount;
        this._onSignIn = onSignIn;
        this._onOpenDashboard = onOpenDashboard;

        this._currentProviderId = null;
        this._currentDashboardUrl = null;
        this._pinnedDefaultIds = new Set();

        this._accountCardPool = [];
        this._signedOutRowPool = [];
        this._destroyed = false;
        this._actorDisposed = false;

        this.actor = createVBox({
            style_class: 'gas-page gas-detail-page',
            x_expand: true,
            visible: false,
        });
        this._actorDestroySigId = this.actor.connect('destroy', () => {
            this._actorDisposed = true;
            this._actorDestroySigId = 0;
        });

        // Header
        const headerRow = createHBox({
            style_class: 'gas-detail-header',
            x_expand: true,
            y_align: Clutter.ActorAlign.CENTER,
        });

        const backInner = createHBox({
            style_class: 'gas-back-btn-inner',
            y_align: Clutter.ActorAlign.CENTER,
        });
        const backChevron = new St.Label({
            text: '‹',
            y_align: Clutter.ActorAlign.CENTER,
            style_class: 'gas-back-chevron',
        });
        this._headerBrandIcon = new St.Icon({
            icon_size: 14,
            x_align: Clutter.ActorAlign.CENTER,
            y_align: Clutter.ActorAlign.CENTER,
            style_class: 'gas-brand-icon',
        });
        this._headerAvatarBin = new St.Bin({
            style_class: 'gas-avatar-ring gas-avatar-ring-xs',
            x_align: Clutter.ActorAlign.CENTER,
            y_align: Clutter.ActorAlign.CENTER,
            child: this._headerBrandIcon,
        });
        this._headerTitleLabel = new St.Label({
            text: '',
            y_align: Clutter.ActorAlign.CENTER,
            style_class: 'gas-detail-title',
        });
        backInner.add_child(backChevron);
        backInner.add_child(this._headerAvatarBin);
        backInner.add_child(this._headerTitleLabel);

        this._backBtn = new St.Button({
            style_class: 'gas-back-btn',
            can_focus: true,
            track_hover: true,
            accessible_name: _('Back to All Agents (Esc)'),
            child: backInner,
        });
        connectInteractiveButton(this._backBtn, () => {
            onBack();
        });
        this._tooltips?.attach(this._backBtn, _('Back to All Agents (Esc)'));

        const headerSpacer = new St.Widget({x_expand: true});

        this._updatedLabel = new St.Label({
            text: _('Updated just now'),
            y_align: Clutter.ActorAlign.CENTER,
            style_class: 'gas-updated-label',
        });

        headerRow.add_child(this._backBtn);
        headerRow.add_child(headerSpacer);
        headerRow.add_child(this._updatedLabel);

        // Scrollable drill-down body
        this._scrollView = new St.ScrollView({
            style_class: 'gas-scroll-view gas-detail-scroll',
            hscrollbar_policy: St.PolicyType.NEVER,
            vscrollbar_policy: St.PolicyType.AUTOMATIC,
            overlay_scrollbars: true,
            x_expand: true,
        });

        const bodyBox = createVBox({
            style_class: 'gas-detail-body',
            x_expand: true,
        });

        // 1. Account Cards (one for each signed-in account)
        this._accountCardsBox = createVBox({
            style_class: 'gas-account-cards-box',
            x_expand: true,
        });

        // 2. `Active account` section
        this._accountsSection = createVBox({
            style_class: 'gas-accounts-section',
            x_expand: true,
            visible: false,
        });
        const activeAccountHeader = new St.Label({
            text: _('Active account'),
            x_align: Clutter.ActorAlign.START,
            style_class: 'gas-section-header',
        });

        // `System default` row
        this._sysDefaultCheck = new St.Label({
            text: '',
            y_align: Clutter.ActorAlign.CENTER,
            style_class: 'gas-account-check',
        });
        const sysDefaultTitle = new St.Label({
            text: _('System default'),
            x_expand: true,
            x_align: Clutter.ActorAlign.START,
            y_align: Clutter.ActorAlign.CENTER,
            style_class: 'gas-account-name',
        });
        const sysDefaultInner = createHBox({
            style_class: 'gas-account-row-inner',
            x_expand: true,
            y_align: Clutter.ActorAlign.CENTER,
        });
        sysDefaultInner.add_child(this._sysDefaultCheck);
        sysDefaultInner.add_child(sysDefaultTitle);

        this._sysDefaultBtn = new St.Button({
            style_class: 'gas-account-row',
            can_focus: true,
            track_hover: true,
            x_expand: true,
            accessible_name: _('System default'),
            child: sysDefaultInner,
        });
        connectInteractiveButton(this._sysDefaultBtn, () => {
            if (!this._currentProviderId)
                return;
            this._pinnedDefaultIds.add(this._currentProviderId);
            this._onSelectAccount(this._currentProviderId, 'default');
        });

        this._accountsSection.add_child(activeAccountHeader);
        this._accountsSection.add_child(this._sysDefaultBtn);

        // 3. `Signed out` Section
        this._signedOutSection = createVBox({
            style_class: 'gas-signed-out-section',
            x_expand: true,
            visible: false,
        });
        const signedOutHeader = new St.Label({
            text: _('Signed out'),
            x_align: Clutter.ActorAlign.START,
            style_class: 'gas-section-header',
        });
        this._signedOutList = createVBox({
            style_class: 'gas-signed-out-list',
            x_expand: true,
        });
        this._signedOutSection.add_child(signedOutHeader);
        this._signedOutSection.add_child(this._signedOutList);

        bodyBox.add_child(this._accountCardsBox);
        bodyBox.add_child(this._accountsSection);
        bodyBox.add_child(this._signedOutSection);
        setScrollChild(this._scrollView, bodyBox);

        // Footer
        const footerBox = createVBox({
            style_class: 'gas-footer-section',
            x_expand: true,
        });
        this._dashboardRow = createFooterRowButton({
            title: _('Usage Dashboard…'),
            trailingGlyph: '↗',
            onActivate: () => {
                if (this._currentDashboardUrl)
                    this._onOpenDashboard(this._currentDashboardUrl);
            },
        });
        const manageRow = createFooterRowButton({
            title: _('Manage Accounts…'),
            onActivate: () => onOpenPreferences(),
        });
        footerBox.add_child(this._dashboardRow.actor);
        footerBox.add_child(manageRow.actor);

        this.actor.add_child(headerRow);
        this.actor.add_child(new St.Widget({style_class: 'gas-divider', x_expand: true}));
        this.actor.add_child(this._scrollView);
        this.actor.add_child(new St.Widget({style_class: 'gas-divider', x_expand: true}));
        this.actor.add_child(footerBox);
    }

    _ensureAccountCardSlot(index) {
        while (this._accountCardPool.length <= index) {
            const card = new AccountCard({
                isMenuOpen: this._isMenuOpen,
                onMakeActive: accountId => {
                    if (!this._currentProviderId)
                        return;
                    this._pinnedDefaultIds.delete(this._currentProviderId);
                    this._onSelectAccount(this._currentProviderId, accountId);
                },
                onToggleTopBar: accountId => {
                    this._toggleTopBarAccount(accountId);
                },
            });
            this._accountCardsBox.add_child(card.actor);
            this._accountCardPool.push(card);
        }
        return this._accountCardPool[index];
    }

    _toggleTopBarAccount(accountId) {
        if (!this._settings || !accountId)
            return;
        const current = getSettingStrvSafe(this._settings, 'panel-account-ids', []);
        const next = current.includes(accountId)
            ? current.filter(id => id !== accountId)
            : [...current, accountId];
        setSettingStrvSafe(this._settings, 'panel-account-ids', next);
    }

    _ensureSignedOutSlot(index) {
        while (this._signedOutRowPool.length <= index) {
            const row = createHBox({
                style_class: 'gas-signed-out-row',
                x_expand: true,
                y_align: Clutter.ActorAlign.CENTER,
            });
            const leftCol = createVBox({
                style_class: 'gas-signed-out-left',
                x_expand: true,
            });
            const nameLabel = new St.Label({
                text: '',
                x_align: Clutter.ActorAlign.START,
                style_class: 'gas-signed-out-name',
            });
            nameLabel.clutter_text.ellipsize = Pango.EllipsizeMode.END;

            const hintLabel = new St.Label({
                text: _('Sign in again to use this account'),
                x_align: Clutter.ActorAlign.START,
                style_class: 'gas-signed-out-hint',
            });
            hintLabel.clutter_text.ellipsize = Pango.EllipsizeMode.END;

            leftCol.add_child(nameLabel);
            leftCol.add_child(hintLabel);

            const slotObj = {
                row,
                nameLabel,
                hintLabel,
                loginCommand: '',
            };

            const signInBtn = new St.Button({
                style_class: 'gas-signin-btn',
                can_focus: true,
                track_hover: true,
                y_align: Clutter.ActorAlign.CENTER,
                accessible_name: _('Sign in'),
                child: new St.Label({
                    text: _('Sign in'),
                    y_align: Clutter.ActorAlign.CENTER,
                    style_class: 'gas-signin-btn-label',
                }),
            });
            connectInteractiveButton(signInBtn, () => {
                if (slotObj.loginCommand)
                    this._onSignIn(slotObj.loginCommand);
            });
            this._tooltips?.attach(
                signInBtn,
                () => (slotObj.loginCommand
                    ? _('Run: %s').replace('%s', slotObj.loginCommand)
                    : _('Sign in via terminal'))
            );

            row.add_child(leftCol);
            row.add_child(signInBtn);
            this._signedOutList.add_child(row);
            this._signedOutRowPool.push(slotObj);
        }
        return this._signedOutRowPool[index];
    }

    update({
        provider,
        reportUpdatedEpoch,
        metricMode,
        themeId,
        nowEpoch,
        panelAccountMode,
        panelAccountIds,
    }) {
        if (!provider)
            return;

        const effectiveAccountMode =
            panelAccountMode ??
            getSettingStringSafe(this._settings, 'panel-account-mode', 'active');
        const effectiveAccountIds = Array.isArray(panelAccountIds)
            ? panelAccountIds
            : getSettingStrvSafe(this._settings, 'panel-account-ids', []);
        const selectedAccountIdSet = new Set(effectiveAccountIds);
        const showTopBarToggle = effectiveAccountMode === 'selected';

        this._currentProviderId = provider.id;
        this._currentDashboardUrl = provider.dashboard_url || null;
        this._dashboardRow.actor.visible = Boolean(this._currentDashboardUrl);

        this._headerBrandIcon.set_gicon(this._getIcon(provider.icon_name));
        const displayName = provider.display_name || provider.id;
        this._headerTitleLabel.set_text(displayName);

        const activeAcc = getActiveAccount(provider);
        const updatedEpoch = activeAcc?.updated_at_epoch || reportUpdatedEpoch || 0;
        this._updatedLabel.set_text(formatRelativeUpdated(updatedEpoch, nowEpoch, _));

        const allAccounts = Array.isArray(provider.accounts) ? provider.accounts : [];
        const usableAccounts = allAccounts.filter(a => a && a.state !== 'signed_out');
        const signedOutAccounts = allAccounts.filter(a => a && a.state === 'signed_out');

        // Detect duplicate labels (e.g. same email across two directories) so source_label disambiguates
        const labelCounts = new Map();
        for (const acc of usableAccounts)
            labelCounts.set(acc.label, (labelCounts.get(acc.label) || 0) + 1);

        const isDefaultPinned = provider.active_account_id === 'default' ||
            this._pinnedDefaultIds.has(provider.id) && activeAcc?.is_system_default;

        // `Active account` section: only meaningful when there is a choice to make
        const hasAccountChoice = usableAccounts.length > 1;
        this._accountsSection.visible = hasAccountChoice;
        this._sysDefaultCheck.set_text(isDefaultPinned ? '✓' : '');
        if (isDefaultPinned)
            this._sysDefaultBtn.add_style_class_name('is-selected');
        else
            this._sysDefaultBtn.remove_style_class_name('is-selected');

        // Account Cards: one for each signed-in account. With no signed-in account,
        // one card shows the active (signed-out or missing) account state.
        const cardAccounts = usableAccounts.length > 0 ? usableAccounts : [activeAcc];
        for (let i = 0; i < cardAccounts.length; i++) {
            const acc = cardAccounts[i];
            const card = this._ensureAccountCardSlot(i);
            const isActive = Boolean(acc && activeAcc && acc.id === activeAcc.id);
            const showSourceLabel = (labelCounts.get(acc?.label) || 0) > 1;
            const tierBadge = acc?.plan_tier ||
                (isActive ? provider.plan_badge : '') ||
                (showSourceLabel ? '' : acc?.source_label) ||
                '';
            card.actor.show();
            card.update({
                account: acc,
                providerDisplayName: displayName,
                tierBadge,
                isActive,
                showActiveControl: hasAccountChoice,
                showSourceLabel,
                showTopBarToggle: showTopBarToggle && usableAccounts.length > 0,
                isShownInTopBar: Boolean(acc && selectedAccountIdSet.has(acc.id)),
                metricMode,
                themeId,
                nowEpoch,
            });
        }
        for (let i = cardAccounts.length; i < this._accountCardPool.length; i++)
            this._accountCardPool[i].actor.hide();

        // Signed out section
        if (signedOutAccounts.length > 0) {
            this._signedOutSection.show();
            for (let i = 0; i < signedOutAccounts.length; i++) {
                const acc = signedOutAccounts[i];
                const slot = this._ensureSignedOutSlot(i);
                slot.nameLabel.set_text(acc.label || acc.id);
                slot.hintLabel.set_text(
                    acc.status_note || acc.error || _('Sign in again to use this account')
                );
                slot.loginCommand = acc.login_command || '';
                slot.row.show();
            }
            for (let i = signedOutAccounts.length; i < this._signedOutRowPool.length; i++)
                this._signedOutRowPool[i].row.hide();
        } else {
            this._signedOutSection.hide();
        }
    }

    focusBackButton() {
        this._backBtn?.grab_key_focus?.();
    }

    handleKeyPress(event) {
        const symbol = event.get_key_symbol();
        if (symbol !== Clutter.KEY_Down && symbol !== Clutter.KEY_Up)
            return Clutter.EVENT_PROPAGATE;

        const focusables = [];
        for (const card of this._accountCardPool) {
            if (card.actor?.visible)
                focusables.push(...card.getFocusables());
        }
        if (this._accountsSection?.visible && this._sysDefaultBtn?.visible)
            focusables.push(this._sysDefaultBtn);
        if (focusables.length === 0)
            return Clutter.EVENT_PROPAGATE;

        const currentFocus = global.stage?.get_key_focus?.() ?? null;
        const curIdx = focusables.indexOf(currentFocus);
        let nextIdx;
        if (curIdx === -1) {
            nextIdx = symbol === Clutter.KEY_Down ? 0 : focusables.length - 1;
        } else if (symbol === Clutter.KEY_Down) {
            nextIdx = (curIdx + 1) % focusables.length;
        } else {
            nextIdx = (curIdx - 1 + focusables.length) % focusables.length;
        }

        focusables[nextIdx]?.grab_key_focus?.();
        return Clutter.EVENT_STOP;
    }

    repaintBars() {
        if (this._destroyed || this._actorDisposed)
            return;
        for (const card of this._accountCardPool) {
            if (card.actor.visible)
                card.repaintBars();
        }
    }

    destroy() {
        if (this._destroyed)
            return;
        this._destroyed = true;

        for (const card of this._accountCardPool)
            card.destroy();
        this._accountCardPool = [];
        this._signedOutRowPool = [];

        if (!this._actorDisposed && this.actor && this._actorDestroySigId) {
            try {
                this.actor.disconnect(this._actorDestroySigId);
            } catch (_e) {}
            this._actorDestroySigId = 0;
        }
    }
}
