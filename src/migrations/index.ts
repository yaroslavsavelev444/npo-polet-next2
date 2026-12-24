import * as fpvMotion from "./20261224_120000_fpv_motion.ts";
import * as fpvProductMotion from "./20261224_120100_fpv_product_motion.ts";
import * as productSku from "./20261221_120000_product_sku.ts";
import * as cdek from "./20261215_120000_cdek.ts";
import * as comingSoon from "./20261218_130000_coming_soon.ts";
import * as vooltoorMotion from "./20261218_120000_vooltoor_motion.ts";
import * as migration_20261210_120000_order_invoices from "./20261210_120000_order_invoices.ts";
import * as migration_20260708_081550_initial from "./20260708_081550_initial.ts";
import * as migration_20260710_085725 from "./20260710_085725.ts";
import * as migration_20260710_100518_drop_legacy_audit_columns from "./20260710_100518_drop_legacy_audit_columns.ts";
import * as migration_20260710_100650_drop_legacy_audit_columns from "./20260710_100650_drop_legacy_audit_columns.ts";
import * as migration_20260710_120000_account_deletion_requests from "./20260710_120000_account_deletion_requests.ts";
import * as migration_20260713_080049_hero_background from "./20260713_080049_hero_background.ts";
import * as migration_20260713_093858_legacy_data_migration_support from "./20260713_093858_legacy_data_migration_support.ts";
import * as migration_20260714_115946_legacy_password_migrated_flag from "./20260714_115946_legacy_password_migrated_flag.ts";
import * as migration_20260717_121326_add_products_previous_slugs from "./20260717_121326_add_products_previous_slugs.ts";
import * as migration_20260717_170000_feedback_simplify from "./20260717_170000_feedback_simplify.ts";
import * as migration_20260719_120000_auth_images from "./20260719_120000_auth_images.ts";
import * as migration_20260719_140000_order_address_house_apartment from "./20260719_140000_order_address_house_apartment.ts";
import * as migration_20260902_120000_sessions_payload_session_id from "./20260902_120000_sessions_payload_session_id.ts";
import * as migration_20260902_180000_knowledge_module from "./20260902_180000_knowledge_module.ts";
import * as migration_20260903_120000_order_address_structured from "./20260903_120000_order_address_structured.ts";
import * as migration_20260904_120000_order_contact_phones from "./20260904_120000_order_contact_phones.ts";
import * as migration_20260904_153241_promo_codes from "./20260904_153241_promo_codes.ts";
import * as migration_20260907_120000_faq_richtext_and_anchors from "./20260907_120000_faq_richtext_and_anchors.ts";
import * as migration_20260907_160000_contact_requests from "./20260907_160000_contact_requests.ts";
import * as migration_20260909_120000_cart_onboarding_seen from "./20260909_120000_cart_onboarding_seen.ts";
import * as migration_20260911_120000_banners_module from "./20260911_120000_banners_module.ts";
import * as migration_20260918_120000_home_documents from "./20260918_120000_home_documents.ts";
import * as migration_20260922_120000_trusted_devices from "./20260922_120000_trusted_devices.ts";
import * as migration_20260924_120000_social_links_platforms from "./20260924_120000_social_links_platforms.ts";
import * as migration_20260925_120000_print_service_requests from "./20260925_120000_print_service_requests.ts";
import * as migration_20260927_120000_search_trgm from "./20260927_120000_search_trgm.ts";
import * as migration_20260927_180000_catalog_facets from "./20260927_180000_catalog_facets.ts";
import * as migration_20260928_120000_company_kpp_ogrn from "./20260928_120000_company_kpp_ogrn.ts";
import * as migration_20260928_140000_restock_and_product_requests from "./20260928_140000_restock_and_product_requests.ts";
import * as migration_20260928_180000_error_events from "./20260928_180000_error_events.ts";
import * as migration_20261006_120000_product_motion from "./20261006_120000_product_motion.ts";
import * as migration_20261011_120000_support_chat from "./20261011_120000_support_chat.ts";
import * as migration_20261012_120000_support_chat_ban from "./20261012_120000_support_chat_ban.ts";
import * as migration_20261013_120000_user_identities from "./20261013_120000_user_identities.ts";
import * as migration_20261015_120000_settings_yandex_id from "./20261015_120000_settings_yandex_id.ts";
import * as migration_20261023_120000_knowledge_search_text_index from "./20261023_120000_knowledge_search_text_index.ts";
import * as migration_20261114_120000_checkout_order_attempts from "./20261114_120000_checkout_order_attempts.ts";
import * as migration_20261117_120000_security_solutions_and_shipping_invoice from "./20261117_120000_security_solutions_and_shipping_invoice.ts";
import * as migration_20261205_120000_print_request_attachments from "./20261205_120000_print_request_attachments.ts";
import * as migration_20261205_130000_faq_answer_feedback from "./20261205_130000_faq_answer_feedback.ts";

import * as migration_20261208_120000_manager_work_read_state from "./20261208_120000_manager_work_read_state.ts";

import * as migration_20261214_120000_order_documents from "./20261214_120000_order_documents.ts";

export const migrations = [
	{
		up: migration_20260708_081550_initial.up,
		down: migration_20260708_081550_initial.down,
		name: "20260708_081550_initial",
	},
	{
		up: migration_20260710_085725.up,
		down: migration_20260710_085725.down,
		name: "20260710_085725",
	},
	{
		up: migration_20260710_100518_drop_legacy_audit_columns.up,
		down: migration_20260710_100518_drop_legacy_audit_columns.down,
		name: "20260710_100518_drop_legacy_audit_columns",
	},
	{
		up: migration_20260710_100650_drop_legacy_audit_columns.up,
		down: migration_20260710_100650_drop_legacy_audit_columns.down,
		name: "20260710_100650_drop_legacy_audit_columns",
	},
	{
		up: migration_20260710_120000_account_deletion_requests.up,
		down: migration_20260710_120000_account_deletion_requests.down,
		name: "20260710_120000_account_deletion_requests",
	},
	{
		up: migration_20260713_080049_hero_background.up,
		down: migration_20260713_080049_hero_background.down,
		name: "20260713_080049_hero_background",
	},
	{
		up: migration_20260713_093858_legacy_data_migration_support.up,
		down: migration_20260713_093858_legacy_data_migration_support.down,
		name: "20260713_093858_legacy_data_migration_support",
	},
	{
		up: migration_20260714_115946_legacy_password_migrated_flag.up,
		down: migration_20260714_115946_legacy_password_migrated_flag.down,
		name: "20260714_115946_legacy_password_migrated_flag",
	},
	{
		up: migration_20260717_121326_add_products_previous_slugs.up,
		down: migration_20260717_121326_add_products_previous_slugs.down,
		name: "20260717_121326_add_products_previous_slugs",
	},
	{
		up: migration_20260717_170000_feedback_simplify.up,
		down: migration_20260717_170000_feedback_simplify.down,
		name: "20260717_170000_feedback_simplify",
	},
	{
		up: migration_20260719_120000_auth_images.up,
		down: migration_20260719_120000_auth_images.down,
		name: "20260719_120000_auth_images",
	},
	{
		up: migration_20260719_140000_order_address_house_apartment.up,
		down: migration_20260719_140000_order_address_house_apartment.down,
		name: "20260719_140000_order_address_house_apartment",
	},
	{
		up: migration_20260902_120000_sessions_payload_session_id.up,
		down: migration_20260902_120000_sessions_payload_session_id.down,
		name: "20260902_120000_sessions_payload_session_id",
	},
	{
		up: migration_20260902_180000_knowledge_module.up,
		down: migration_20260902_180000_knowledge_module.down,
		name: "20260902_180000_knowledge_module",
	},
	{
		up: migration_20260903_120000_order_address_structured.up,
		down: migration_20260903_120000_order_address_structured.down,
		name: "20260903_120000_order_address_structured",
	},
	{
		up: migration_20260904_120000_order_contact_phones.up,
		down: migration_20260904_120000_order_contact_phones.down,
		name: "20260904_120000_order_contact_phones",
	},
	{
		up: migration_20260904_153241_promo_codes.up,
		down: migration_20260904_153241_promo_codes.down,
		name: "20260904_153241_promo_codes",
	},
	{
		up: migration_20260907_120000_faq_richtext_and_anchors.up,
		down: migration_20260907_120000_faq_richtext_and_anchors.down,
		name: "20260907_120000_faq_richtext_and_anchors",
	},
	{
		up: migration_20260907_160000_contact_requests.up,
		down: migration_20260907_160000_contact_requests.down,
		name: "20260907_160000_contact_requests",
	},
	{
		up: migration_20260909_120000_cart_onboarding_seen.up,
		down: migration_20260909_120000_cart_onboarding_seen.down,
		name: "20260909_120000_cart_onboarding_seen",
	},
	{
		up: migration_20260911_120000_banners_module.up,
		down: migration_20260911_120000_banners_module.down,
		name: "20260911_120000_banners_module",
	},
	{
		up: migration_20260918_120000_home_documents.up,
		down: migration_20260918_120000_home_documents.down,
		name: "20260918_120000_home_documents",
	},
	{
		up: migration_20260922_120000_trusted_devices.up,
		down: migration_20260922_120000_trusted_devices.down,
		name: "20260922_120000_trusted_devices",
	},
	{
		up: migration_20260924_120000_social_links_platforms.up,
		down: migration_20260924_120000_social_links_platforms.down,
		name: "20260924_120000_social_links_platforms",
	},
	{
		up: migration_20260925_120000_print_service_requests.up,
		down: migration_20260925_120000_print_service_requests.down,
		name: "20260925_120000_print_service_requests",
	},
	{
		up: migration_20260927_120000_search_trgm.up,
		down: migration_20260927_120000_search_trgm.down,
		name: "20260927_120000_search_trgm",
	},
	{
		up: migration_20260927_180000_catalog_facets.up,
		down: migration_20260927_180000_catalog_facets.down,
		name: "20260927_180000_catalog_facets",
	},
	{
		up: migration_20260928_120000_company_kpp_ogrn.up,
		down: migration_20260928_120000_company_kpp_ogrn.down,
		name: "20260928_120000_company_kpp_ogrn",
	},
	{
		up: migration_20260928_140000_restock_and_product_requests.up,
		down: migration_20260928_140000_restock_and_product_requests.down,
		name: "20260928_140000_restock_and_product_requests",
	},
	{
		up: migration_20260928_180000_error_events.up,
		down: migration_20260928_180000_error_events.down,
		name: "20260928_180000_error_events",
	},
	{
		up: migration_20261006_120000_product_motion.up,
		down: migration_20261006_120000_product_motion.down,
		name: "20261006_120000_product_motion",
	},
	{
		up: migration_20261011_120000_support_chat.up,
		down: migration_20261011_120000_support_chat.down,
		name: "20261011_120000_support_chat",
	},
	{
		up: migration_20261012_120000_support_chat_ban.up,
		down: migration_20261012_120000_support_chat_ban.down,
		name: "20261012_120000_support_chat_ban",
	},
	{
		up: migration_20261013_120000_user_identities.up,
		down: migration_20261013_120000_user_identities.down,
		name: "20261013_120000_user_identities",
	},
	{
		up: migration_20261015_120000_settings_yandex_id.up,
		down: migration_20261015_120000_settings_yandex_id.down,
		name: "20261015_120000_settings_yandex_id",
	},
	{
		up: migration_20261023_120000_knowledge_search_text_index.up,
		down: migration_20261023_120000_knowledge_search_text_index.down,
		name: "20261023_120000_knowledge_search_text_index",
	},
	{
		up: migration_20261114_120000_checkout_order_attempts.up,
		down: migration_20261114_120000_checkout_order_attempts.down,
		name: "20261114_120000_checkout_order_attempts",
	},
	{
		up: migration_20261117_120000_security_solutions_and_shipping_invoice.up,
		down: migration_20261117_120000_security_solutions_and_shipping_invoice.down,
		name: "20261117_120000_security_solutions_and_shipping_invoice",
	},
	{
		up: migration_20261205_120000_print_request_attachments.up,
		down: migration_20261205_120000_print_request_attachments.down,
		name: "20261205_120000_print_request_attachments",
	},
	{
		up: migration_20261205_130000_faq_answer_feedback.up,
		down: migration_20261205_130000_faq_answer_feedback.down,
		name: "20261205_130000_faq_answer_feedback",
	},
	{
		up: migration_20261208_120000_manager_work_read_state.up,
		down: migration_20261208_120000_manager_work_read_state.down,
		name: "20261208_120000_manager_work_read_state",
	},
	{
		up: migration_20261210_120000_order_invoices.up,
		down: migration_20261210_120000_order_invoices.down,
		name: "20261210_120000_order_invoices",
	},
	{
		up: migration_20261214_120000_order_documents.up,
		down: migration_20261214_120000_order_documents.down,
		name: "20261214_120000_order_documents",
	},
	{
		up: cdek.up,
		down: cdek.down,
		name: "20261215_120000_cdek",
	},
	{
		up: vooltoorMotion.up,
		down: vooltoorMotion.down,
		name: "20261218_120000_vooltoor_motion",
	},
	{
		up: comingSoon.up,
		down: comingSoon.down,
		name: "20261218_130000_coming_soon",
	},
	{
		up: productSku.up,
		down: productSku.down,
		name: "20261221_120000_product_sku",
	},
	{
		up: fpvMotion.up,
		down: fpvMotion.down,
		name: "20261224_120000_fpv_motion",
	},
	{
		up: fpvProductMotion.up,
		down: fpvProductMotion.down,
		name: "20261224_120100_fpv_product_motion",
	},
];
