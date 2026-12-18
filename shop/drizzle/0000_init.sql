CREATE TYPE "public"."admin_role" AS ENUM('owner', 'staff');--> statement-breakpoint
CREATE TYPE "public"."banner_position" AS ENUM('hero', 'strip', 'footer', 'lookbook');--> statement-breakpoint
CREATE TYPE "public"."coupon_kind" AS ENUM('amount', 'percent', 'shipping');--> statement-breakpoint
CREATE TYPE "public"."order_status" AS ENUM('pending_payment', 'paid', 'preparing', 'shipped', 'delivered', 'cancelled', 'expired', 'returned');--> statement-breakpoint
CREATE TYPE "public"."point_kind" AS ENUM('signup', 'review', 'order_reward', 'order_reward_cancel', 'order_use', 'order_use_cancel', 'refund', 'admin', 'review_cancel', 'expire');--> statement-breakpoint
CREATE TYPE "public"."product_status" AS ENUM('active', 'hidden', 'soldout');--> statement-breakpoint
CREATE TYPE "public"."review_status" AS ENUM('visible', 'hidden', 'pending');--> statement-breakpoint
CREATE TABLE "admin_logs" (
	"id" serial PRIMARY KEY NOT NULL,
	"admin_id" integer,
	"action" text NOT NULL,
	"target" text NOT NULL,
	"detail" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "admin_password_reset_tokens" (
	"token_hash" text PRIMARY KEY NOT NULL,
	"admin_id" integer NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"used_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "admin_sessions" (
	"token_hash" text PRIMARY KEY NOT NULL,
	"admin_id" integer NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "admin_users" (
	"id" serial PRIMARY KEY NOT NULL,
	"email" text NOT NULL,
	"name" text NOT NULL,
	"password_hash" text NOT NULL,
	"role" "admin_role" DEFAULT 'staff' NOT NULL,
	"permissions" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"failed_logins" integer DEFAULT 0 NOT NULL,
	"locked_until" timestamp with time zone,
	"last_login_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "admin_users_email_unique" UNIQUE("email")
);
--> statement-breakpoint
CREATE TABLE "banners" (
	"id" serial PRIMARY KEY NOT NULL,
	"position" "banner_position" DEFAULT 'hero' NOT NULL,
	"eyebrow" text DEFAULT '' NOT NULL,
	"title" text NOT NULL,
	"subtitle" text DEFAULT '' NOT NULL,
	"href" text NOT NULL,
	"image_url" text,
	"mobile_image_url" text,
	"html" text,
	"mobile_html" text,
	"hide_text" boolean DEFAULT false NOT NULL,
	"text_align" text DEFAULT 'left' NOT NULL,
	"text_valign" text DEFAULT 'auto' NOT NULL,
	"link_new_tab" boolean DEFAULT false NOT NULL,
	"device" text DEFAULT 'both' NOT NULL,
	"bg_from" text DEFAULT '#f3f4f6' NOT NULL,
	"bg_to" text DEFAULT '#e5e7eb' NOT NULL,
	"dark" boolean DEFAULT false NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"starts_at" timestamp with time zone,
	"ends_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "banners_text_pos_check" CHECK ("banners"."text_align" IN ('left','center','right') AND "banners"."text_valign" IN ('auto','top','middle','bottom')),
	CONSTRAINT "banners_device_check" CHECK ("banners"."device" IN ('both','pc','mobile'))
);
--> statement-breakpoint
CREATE TABLE "benefit_products" (
	"benefit_id" integer NOT NULL,
	"product_id" integer NOT NULL,
	CONSTRAINT "benefit_products_benefit_id_product_id_pk" PRIMARY KEY("benefit_id","product_id")
);
--> statement-breakpoint
CREATE TABLE "benefits" (
	"id" serial PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"starts_at" timestamp with time zone NOT NULL,
	"ends_at" timestamp with time zone,
	"type" text DEFAULT 'percent' NOT NULL,
	"value" integer NOT NULL,
	"unit" integer DEFAULT 1 NOT NULL,
	"rounding" text DEFAULT 'round' NOT NULL,
	"scope" text DEFAULT 'items' NOT NULL,
	"category_ids" text[] DEFAULT '{}'::text[] NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "benefits_value_check" CHECK (("benefits"."type" = 'amount' AND "benefits"."value" > 0) OR ("benefits"."type" = 'percent' AND "benefits"."value" BETWEEN 1 AND 99)),
	CONSTRAINT "benefits_period_check" CHECK ("benefits"."ends_at" > "benefits"."starts_at"),
	CONSTRAINT "benefits_unit_check" CHECK ("benefits"."unit" IN (1, 10, 100, 1000)),
	CONSTRAINT "benefits_rounding_check" CHECK ("benefits"."rounding" IN ('round', 'floor', 'ceil')),
	CONSTRAINT "benefits_scope_check" CHECK ("benefits"."scope" IN ('all', 'items', 'exclude', 'category'))
);
--> statement-breakpoint
CREATE TABLE "brands" (
	"name" text PRIMARY KEY NOT NULL,
	"logo_url" text,
	"intro" text DEFAULT '' NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "cart_items" (
	"id" serial PRIMARY KEY NOT NULL,
	"cart_id" uuid NOT NULL,
	"variant_id" integer NOT NULL,
	"quantity" integer NOT NULL,
	CONSTRAINT "cart_items_qty_check" CHECK ("cart_items"."quantity" > 0)
);
--> statement-breakpoint
CREATE TABLE "carts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"customer_id" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "categories" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"parent_id" text,
	"sort" integer DEFAULT 0 NOT NULL,
	"visible" boolean DEFAULT true NOT NULL,
	"auto_rule" jsonb,
	"accent" boolean DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE TABLE "category_pins" (
	"category_id" text NOT NULL,
	"product_id" integer NOT NULL,
	"sort" integer NOT NULL,
	CONSTRAINT "category_pins_category_id_product_id_pk" PRIMARY KEY("category_id","product_id")
);
--> statement-breakpoint
CREATE TABLE "claim_items" (
	"claim_id" integer NOT NULL,
	"order_item_id" integer NOT NULL,
	"quantity" integer NOT NULL,
	"exchange_variant_id" integer,
	CONSTRAINT "claim_items_claim_id_order_item_id_pk" PRIMARY KEY("claim_id","order_item_id"),
	CONSTRAINT "claim_items_qty_check" CHECK ("claim_items"."quantity" > 0)
);
--> statement-breakpoint
CREATE TABLE "claims" (
	"id" serial PRIMARY KEY NOT NULL,
	"order_id" integer NOT NULL,
	"customer_id" integer,
	"type" text NOT NULL,
	"reason_code" text NOT NULL,
	"reason" text DEFAULT '' NOT NULL,
	"images" text[] DEFAULT '{}'::text[] NOT NULL,
	"status" text DEFAULT 'requested' NOT NULL,
	"refund_amount" integer DEFAULT 0 NOT NULL,
	"return_fee" integer DEFAULT 0 NOT NULL,
	"answer" text DEFAULT '' NOT NULL,
	"admin_memo" text DEFAULT '' NOT NULL,
	"handled_by" integer,
	"handled_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "claims_type_check" CHECK ("claims"."type" IN ('cancel','return','exchange')),
	CONSTRAINT "claims_status_check" CHECK ("claims"."status" IN ('requested','approved','rejected','completed','withdrawn')),
	CONSTRAINT "claims_amount_check" CHECK ("claims"."refund_amount" >= 0 AND "claims"."return_fee" >= 0)
);
--> statement-breakpoint
CREATE TABLE "content_pages" (
	"key" text PRIMARY KEY NOT NULL,
	"title" text NOT NULL,
	"content" text DEFAULT '' NOT NULL,
	"effective_date" text,
	"updated_by" integer,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "coupon_products" (
	"coupon_id" integer NOT NULL,
	"product_id" integer NOT NULL,
	CONSTRAINT "coupon_products_coupon_id_product_id_pk" PRIMARY KEY("coupon_id","product_id")
);
--> statement-breakpoint
CREATE TABLE "coupons" (
	"id" serial PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"kind" "coupon_kind" NOT NULL,
	"value" integer NOT NULL,
	"max_discount" integer DEFAULT 0 NOT NULL,
	"trunc_unit" integer DEFAULT 1 NOT NULL,
	"issue_type" text NOT NULL,
	"target_mode" text DEFAULT 'all' NOT NULL,
	"target_customer_ids" integer[] DEFAULT '{}'::int[] NOT NULL,
	"target_issued_at" timestamp with time zone,
	"cond" text,
	"cond_qty" integer DEFAULT 2 NOT NULL,
	"down_mode" text DEFAULT 'member' NOT NULL,
	"inactive_days" integer DEFAULT 90 NOT NULL,
	"reissue" boolean DEFAULT false NOT NULL,
	"reg_months" integer DEFAULT 1 NOT NULL,
	"reg_day" integer DEFAULT 1 NOT NULL,
	"reg_hour" integer DEFAULT 8 NOT NULL,
	"reg_minute" integer DEFAULT 0 NOT NULL,
	"reg_qty" integer DEFAULT 1 NOT NULL,
	"show_at" timestamp with time zone,
	"code" text,
	"issue_limit" integer,
	"issue_until" timestamp with time zone,
	"period_mode" text DEFAULT 'days' NOT NULL,
	"starts_at" timestamp with time zone,
	"ends_at" timestamp with time zone,
	"valid_days" integer DEFAULT 30 NOT NULL,
	"scope" text DEFAULT 'order' NOT NULL,
	"product_mode" text DEFAULT 'all' NOT NULL,
	"category_mode" text DEFAULT 'all' NOT NULL,
	"category_ids" text[] DEFAULT '{}'::text[] NOT NULL,
	"min_mode" text DEFAULT 'none' NOT NULL,
	"min_order" integer DEFAULT 0 NOT NULL,
	"calc_base" text DEFAULT 'before' NOT NULL,
	"same_limit" integer DEFAULT 1 NOT NULL,
	"pay_methods" text[] DEFAULT '{}'::text[] NOT NULL,
	"deleted_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "coupons_code_unique" UNIQUE("code"),
	CONSTRAINT "coupons_value_check" CHECK ("coupons"."value" > 0 AND ("coupons"."kind" = 'amount' OR "coupons"."value" <= 99) AND "coupons"."max_discount" >= 0 AND "coupons"."min_order" >= 0 AND "coupons"."valid_days" > 0),
	CONSTRAINT "coupons_issue_type_check" CHECK ("coupons"."issue_type" IN ('target','cond','down','regular','code')),
	CONSTRAINT "coupons_cond_check" CHECK ("coupons"."issue_type" <> 'cond' OR "coupons"."cond" IN ('join','order','delivered','first','qty','review')),
	CONSTRAINT "coupons_modes_check" CHECK ("coupons"."target_mode" IN ('all','members') AND "coupons"."down_mode" IN ('member','inactive') AND "coupons"."period_mode" IN ('fixed','days') AND "coupons"."scope" IN ('order','item') AND "coupons"."product_mode" IN ('all','items','exclude') AND "coupons"."category_mode" IN ('all','in','ex') AND "coupons"."min_mode" IN ('none','order','item') AND "coupons"."calc_base" IN ('before','after')),
	CONSTRAINT "coupons_trunc_check" CHECK ("coupons"."trunc_unit" IN (1,10,100,1000)),
	CONSTRAINT "coupons_period_check" CHECK ("coupons"."period_mode" = 'days' OR ("coupons"."starts_at" IS NOT NULL AND "coupons"."ends_at" IS NOT NULL AND "coupons"."ends_at" > "coupons"."starts_at"))
);
--> statement-breakpoint
CREATE TABLE "cron_runs" (
	"id" serial PRIMARY KEY NOT NULL,
	"job" text NOT NULL,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone,
	"ok" boolean,
	"detail" jsonb
);
--> statement-breakpoint
CREATE TABLE "customer_addresses" (
	"id" serial PRIMARY KEY NOT NULL,
	"customer_id" integer NOT NULL,
	"label" text DEFAULT '' NOT NULL,
	"recipient_name" text NOT NULL,
	"recipient_phone" text NOT NULL,
	"zipcode" text NOT NULL,
	"address1" text NOT NULL,
	"address2" text DEFAULT '' NOT NULL,
	"delivery_memo" text DEFAULT '' NOT NULL,
	"is_default" boolean DEFAULT false NOT NULL,
	"last_used_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "customer_coupons" (
	"id" serial PRIMARY KEY NOT NULL,
	"coupon_id" integer NOT NULL,
	"customer_id" integer NOT NULL,
	"ref" text DEFAULT '' NOT NULL,
	"seq" integer DEFAULT 1 NOT NULL,
	"issued_at" timestamp with time zone DEFAULT now() NOT NULL,
	"starts_at" timestamp with time zone,
	"expires_at" timestamp with time zone NOT NULL,
	"used_order_id" integer,
	"used_at" timestamp with time zone,
	"used_discount" integer DEFAULT 0 NOT NULL,
	"used_product_id" integer,
	"issued_by" integer
);
--> statement-breakpoint
CREATE TABLE "customer_grades" (
	"id" serial PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"sort" integer DEFAULT 0 NOT NULL,
	"min_spend" integer DEFAULT 0 NOT NULL,
	"min_orders" integer DEFAULT 0 NOT NULL,
	"discount_percent" integer DEFAULT 0 NOT NULL,
	"point_rate_bp" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "customer_grades_check" CHECK ("customer_grades"."min_spend" >= 0 AND "customer_grades"."min_orders" >= 0 AND "customer_grades"."discount_percent" BETWEEN 0 AND 99 AND "customer_grades"."point_rate_bp" BETWEEN 0 AND 10000)
);
--> statement-breakpoint
CREATE TABLE "customer_sessions" (
	"token_hash" text PRIMARY KEY NOT NULL,
	"customer_id" integer NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "customers" (
	"id" serial PRIMARY KEY NOT NULL,
	"email" text,
	"password_hash" text NOT NULL,
	"name" text NOT NULL,
	"phone" text NOT NULL,
	"terms_agreed_at" timestamp with time zone NOT NULL,
	"privacy_agreed_at" timestamp with time zone NOT NULL,
	"marketing_agreed_at" timestamp with time zone,
	"marketing_email_agreed_at" timestamp with time zone,
	"marketing_sms_agreed_at" timestamp with time zone,
	"failed_logins" integer DEFAULT 0 NOT NULL,
	"locked_until" timestamp with time zone,
	"last_login_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"admin_memo" text DEFAULT '' NOT NULL,
	"withdrawn_at" timestamp with time zone,
	"kakao_id" text,
	"nickname" text,
	"external_id" text,
	"grade_id" integer,
	"grade_locked" boolean DEFAULT false NOT NULL,
	"birthday" text,
	"blocked_at" timestamp with time zone,
	CONSTRAINT "customers_email_unique" UNIQUE("email"),
	CONSTRAINT "customers_kakao_id_unique" UNIQUE("kakao_id"),
	CONSTRAINT "customers_nickname_unique" UNIQUE("nickname"),
	CONSTRAINT "customers_external_id_unique" UNIQUE("external_id")
);
--> statement-breakpoint
CREATE TABLE "detail_blocks" (
	"position" text NOT NULL,
	"category_id" text DEFAULT '' NOT NULL,
	"images" text[] DEFAULT '{}'::text[] NOT NULL,
	"updated_by" integer,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "detail_blocks_position_category_id_pk" PRIMARY KEY("position","category_id"),
	CONSTRAINT "detail_blocks_position_check" CHECK ("detail_blocks"."position" IN ('top', 'bottom'))
);
--> statement-breakpoint
CREATE TABLE "detail_stickers" (
	"id" serial PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"src" text NOT NULL,
	"created_by" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "detail_templates" (
	"id" serial PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"blocks" jsonb NOT NULL,
	"created_by" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "faqs" (
	"id" serial PRIMARY KEY NOT NULL,
	"category" text NOT NULL,
	"question" text NOT NULL,
	"answer" text NOT NULL,
	"featured" boolean DEFAULT false NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "hidden_brands" (
	"brand" text PRIMARY KEY NOT NULL
);
--> statement-breakpoint
CREATE TABLE "home_section_products" (
	"section_id" integer NOT NULL,
	"product_id" integer NOT NULL,
	"sort" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "home_section_products_section_id_product_id_pk" PRIMARY KEY("section_id","product_id")
);
--> statement-breakpoint
CREATE TABLE "home_sections" (
	"id" serial PRIMARY KEY NOT NULL,
	"title" text NOT NULL,
	"subtitle" text DEFAULT '' NOT NULL,
	"source" text NOT NULL,
	"source_value" text DEFAULT '' NOT NULL,
	"layout" text DEFAULT 'slider' NOT NULL,
	"max_items" integer DEFAULT 12 NOT NULL,
	"sort" integer DEFAULT 0 NOT NULL,
	"visible" boolean DEFAULT true NOT NULL,
	"banner_image_url" text,
	"banner_mobile_image_url" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "inquiries" (
	"id" serial PRIMARY KEY NOT NULL,
	"customer_id" integer NOT NULL,
	"type" text NOT NULL,
	"order_no" text,
	"title" text NOT NULL,
	"content" text NOT NULL,
	"images" text[] DEFAULT '{}'::text[] NOT NULL,
	"answer" text,
	"answered_at" timestamp with time zone,
	"answered_by" integer,
	"answer_seen_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "job_locks" (
	"name" text PRIMARY KEY NOT NULL,
	"locked_until" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "mail_logs" (
	"id" serial PRIMARY KEY NOT NULL,
	"kind" text NOT NULL,
	"to_address" text NOT NULL,
	"subject" text NOT NULL,
	"status" text NOT NULL,
	"provider" text,
	"provider_id" text,
	"error" text,
	"order_id" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "notices" (
	"id" serial PRIMARY KEY NOT NULL,
	"title" text NOT NULL,
	"content" text NOT NULL,
	"pinned" boolean DEFAULT false NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "order_exchange_items" (
	"id" serial PRIMARY KEY NOT NULL,
	"exchange_id" integer NOT NULL,
	"role" text NOT NULL,
	"order_item_id" integer,
	"product_id" integer NOT NULL,
	"variant_id" integer NOT NULL,
	"product_name" text NOT NULL,
	"option_name" text NOT NULL,
	"unit_price" integer NOT NULL,
	"quantity" integer NOT NULL,
	"same_product" boolean DEFAULT false NOT NULL,
	"carrier" text,
	"tracking_no" text,
	CONSTRAINT "order_exchange_items_role_check" CHECK ("order_exchange_items"."role" IN ('old','new')),
	CONSTRAINT "order_exchange_items_qty_check" CHECK ("order_exchange_items"."quantity" > 0)
);
--> statement-breakpoint
CREATE TABLE "order_exchanges" (
	"id" serial PRIMARY KEY NOT NULL,
	"order_id" integer NOT NULL,
	"request_key" text NOT NULL,
	"mode" text NOT NULL,
	"before_amount" integer NOT NULL,
	"after_amount" integer NOT NULL,
	"discount_moved" integer DEFAULT 0 NOT NULL,
	"discount_lost" integer DEFAULT 0 NOT NULL,
	"fee" integer DEFAULT 0 NOT NULL,
	"diff" integer NOT NULL,
	"restock" boolean DEFAULT false NOT NULL,
	"prev_carrier" text,
	"prev_tracking_no" text,
	"memo" text DEFAULT '' NOT NULL,
	"admin_id" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "order_exchanges_mode_check" CHECK ("order_exchanges"."mode" IN ('same','other','mixed')),
	CONSTRAINT "order_exchanges_amounts_check" CHECK ("order_exchanges"."before_amount" >= 0 AND "order_exchanges"."after_amount" >= 0 AND "order_exchanges"."fee" >= 0 AND "order_exchanges"."discount_moved" >= 0 AND "order_exchanges"."discount_lost" >= 0)
);
--> statement-breakpoint
CREATE TABLE "order_items" (
	"id" serial PRIMARY KEY NOT NULL,
	"order_id" integer NOT NULL,
	"product_id" integer NOT NULL,
	"variant_id" integer NOT NULL,
	"product_name" text NOT NULL,
	"option_name" text NOT NULL,
	"unit_price" integer NOT NULL,
	"quantity" integer NOT NULL,
	"line_total" integer NOT NULL,
	"status" text DEFAULT 'pending_payment' NOT NULL,
	"stock_used" boolean DEFAULT false NOT NULL,
	"carrier" text,
	"tracking_no" text,
	"shipped_at" timestamp with time zone,
	"coupon_discount" integer DEFAULT 0 NOT NULL,
	"grade_discount" integer DEFAULT 0 NOT NULL,
	"option_price" integer,
	"shipping_type" text DEFAULT 'default' NOT NULL,
	"shipping_extra" integer DEFAULT 0 NOT NULL,
	"exchange_id" integer,
	"exchange_role" text,
	CONSTRAINT "order_items_status_check" CHECK ("order_items"."status" IN ('pending_payment','paid','preparing','shipped','delivered','cancelled','returned','soldout','exchanged')),
	CONSTRAINT "order_items_qty_check" CHECK ("order_items"."quantity" > 0),
	CONSTRAINT "order_items_exchange_role_check" CHECK ("order_items"."exchange_role" IS NULL OR "order_items"."exchange_role" IN ('old','new')),
	CONSTRAINT "order_items_exchange_old_check" CHECK ("order_items"."exchange_role" IS DISTINCT FROM 'old' OR "order_items"."status" = 'exchanged'),
	CONSTRAINT "order_items_shipping_check" CHECK ("order_items"."shipping_type" IN ('default','free','extra') AND "order_items"."shipping_extra" >= 0)
);
--> statement-breakpoint
CREATE TABLE "order_status_history" (
	"id" serial PRIMARY KEY NOT NULL,
	"order_id" integer NOT NULL,
	"from_status" "order_status",
	"to_status" "order_status" NOT NULL,
	"actor" text NOT NULL,
	"admin_id" integer,
	"note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "orders" (
	"id" serial PRIMARY KEY NOT NULL,
	"order_no" text NOT NULL,
	"status" "order_status" DEFAULT 'pending_payment' NOT NULL,
	"cart_id" uuid,
	"customer_id" integer,
	"orderer_name" text NOT NULL,
	"orderer_phone" text NOT NULL,
	"orderer_email" text,
	"recipient_name" text NOT NULL,
	"recipient_phone" text NOT NULL,
	"zipcode" text NOT NULL,
	"address1" text NOT NULL,
	"address2" text DEFAULT '' NOT NULL,
	"delivery_memo" text DEFAULT '' NOT NULL,
	"customs_code" text DEFAULT '' NOT NULL,
	"subtotal" integer NOT NULL,
	"shipping_fee" integer NOT NULL,
	"remote_fee" integer DEFAULT 0 NOT NULL,
	"shipping_policy" jsonb,
	"discount" integer DEFAULT 0 NOT NULL,
	"coupon_discount" integer DEFAULT 0 NOT NULL,
	"points_used" integer DEFAULT 0 NOT NULL,
	"grade_discount" integer DEFAULT 0 NOT NULL,
	"point_rate_bp" integer DEFAULT 0 NOT NULL,
	"customer_coupon_id" integer,
	"total" integer NOT NULL,
	"receipt_price" integer DEFAULT 0 NOT NULL,
	"cancel_price" integer DEFAULT 0 NOT NULL,
	"refund_price" integer DEFAULT 0 NOT NULL,
	"misu" integer DEFAULT 0 NOT NULL,
	"extra_fee" integer DEFAULT 0 NOT NULL,
	"exchange_adjust" integer DEFAULT 0 NOT NULL,
	"refund_needed" boolean DEFAULT false NOT NULL,
	"card_attempts" jsonb,
	"pay_issue" text,
	"payment_method" text DEFAULT 'bank' NOT NULL,
	"payment_provider" text,
	"stock_held" boolean DEFAULT true NOT NULL,
	"depositor_name" text,
	"bank_account" jsonb,
	"carrier" text,
	"tracking_no" text,
	"cancel_reason" text,
	"cancel_snapshot" jsonb,
	"admin_memo" text DEFAULT '' NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"tracking" jsonb,
	"paid_at" timestamp with time zone,
	"shipped_at" timestamp with time zone,
	"delivered_at" timestamp with time zone,
	"cancelled_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "orders_order_no_unique" UNIQUE("order_no"),
	CONSTRAINT "orders_amounts_check" CHECK ("orders"."receipt_price" >= 0 AND "orders"."cancel_price" >= 0 AND "orders"."refund_price" >= 0),
	CONSTRAINT "orders_extra_fee_check" CHECK ("orders"."extra_fee" >= 0),
	CONSTRAINT "orders_total_check" CHECK ("orders"."total" = "orders"."subtotal" + "orders"."shipping_fee" - "orders"."discount" AND "orders"."total" >= 0),
	CONSTRAINT "orders_discount_check" CHECK ("orders"."discount" = "orders"."coupon_discount" + "orders"."points_used" AND "orders"."coupon_discount" >= 0 AND "orders"."points_used" >= 0)
);
--> statement-breakpoint
CREATE TABLE "password_reset_tokens" (
	"token_hash" text PRIMARY KEY NOT NULL,
	"customer_id" integer NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"used_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "payment_attempts" (
	"id" serial PRIMARY KEY NOT NULL,
	"order_id" integer NOT NULL,
	"provider" text NOT NULL,
	"method" text,
	"pg_order_id" text NOT NULL,
	"amount" integer NOT NULL,
	"payment_request_id" integer,
	"status" text DEFAULT 'ready' NOT NULL,
	"error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "payment_attempts_pg_order_id_unique" UNIQUE("pg_order_id"),
	CONSTRAINT "payment_attempts_amount_check" CHECK ("payment_attempts"."amount" > 0),
	CONSTRAINT "payment_attempts_status_check" CHECK ("payment_attempts"."status" IN ('ready','approved','failed','expired','cancelled'))
);
--> statement-breakpoint
CREATE TABLE "payment_cancels" (
	"id" serial PRIMARY KEY NOT NULL,
	"payment_id" integer NOT NULL,
	"amount" integer NOT NULL,
	"tax_free_amount" integer DEFAULT 0 NOT NULL,
	"reason" text DEFAULT '' NOT NULL,
	"idempotency_key" text NOT NULL,
	"status" text DEFAULT 'done' NOT NULL,
	"pg_cancel_key" text,
	"error" text,
	"admin_id" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"completed_at" timestamp with time zone,
	CONSTRAINT "payment_cancels_idempotency_key_unique" UNIQUE("idempotency_key"),
	CONSTRAINT "payment_cancels_pg_cancel_key_unique" UNIQUE("pg_cancel_key"),
	CONSTRAINT "payment_cancels_amount_check" CHECK ("payment_cancels"."amount" > 0 AND "payment_cancels"."tax_free_amount" >= 0 AND "payment_cancels"."tax_free_amount" <= "payment_cancels"."amount"),
	CONSTRAINT "payment_cancels_status_check" CHECK ("payment_cancels"."status" IN ('pending','done','failed'))
);
--> statement-breakpoint
CREATE TABLE "payment_events" (
	"id" serial PRIMARY KEY NOT NULL,
	"provider" text NOT NULL,
	"event_key" text NOT NULL,
	"event_type" text DEFAULT '' NOT NULL,
	"order_id" integer,
	"payment_id" integer,
	"attempt_id" integer,
	"payload" jsonb,
	"status" text DEFAULT 'received' NOT NULL,
	"error" text,
	"received_at" timestamp with time zone DEFAULT now() NOT NULL,
	"processed_at" timestamp with time zone,
	CONSTRAINT "payment_events_status_check" CHECK ("payment_events"."status" IN ('received','processed','ignored','failed'))
);
--> statement-breakpoint
CREATE TABLE "payment_requests" (
	"id" serial PRIMARY KEY NOT NULL,
	"order_id" integer NOT NULL,
	"amount" integer NOT NULL,
	"message" text DEFAULT '' NOT NULL,
	"status" text DEFAULT 'open' NOT NULL,
	"token" text NOT NULL,
	"admin_id" integer,
	"receipt_before" integer DEFAULT 0 NOT NULL,
	"paid_amount" integer,
	"close_note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"paid_at" timestamp with time zone,
	"closed_at" timestamp with time zone,
	CONSTRAINT "payment_requests_token_unique" UNIQUE("token"),
	CONSTRAINT "payment_requests_amount_check" CHECK ("payment_requests"."amount" > 0),
	CONSTRAINT "payment_requests_status_check" CHECK ("payment_requests"."status" IN ('open','paid','cancelled'))
);
--> statement-breakpoint
CREATE TABLE "payments" (
	"id" serial PRIMARY KEY NOT NULL,
	"order_id" integer NOT NULL,
	"provider" text NOT NULL,
	"payment_key" text NOT NULL,
	"payment_attempt_id" integer,
	"method" text,
	"amount" integer NOT NULL,
	"status" text NOT NULL,
	"approved_at" timestamp with time zone,
	"cancelled_amount" integer DEFAULT 0 NOT NULL,
	"cancelled_at" timestamp with time zone,
	"raw" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "payments_payment_attempt_id_unique" UNIQUE("payment_attempt_id"),
	CONSTRAINT "payments_cancelled_amount_check" CHECK ("payments"."cancelled_amount" >= 0 AND "payments"."cancelled_amount" <= "payments"."amount")
);
--> statement-breakpoint
CREATE TABLE "point_ledger" (
	"id" serial PRIMARY KEY NOT NULL,
	"customer_id" integer NOT NULL,
	"delta" integer NOT NULL,
	"kind" "point_kind" NOT NULL,
	"memo" text DEFAULT '' NOT NULL,
	"order_id" integer,
	"admin_id" integer,
	"ref" text,
	"available_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "point_ledger_delta_check" CHECK ("point_ledger"."delta" <> 0)
);
--> statement-breakpoint
CREATE TABLE "popups" (
	"id" serial PRIMARY KEY NOT NULL,
	"title" text NOT NULL,
	"content" text DEFAULT '' NOT NULL,
	"image_url" text,
	"href" text,
	"device" text DEFAULT 'both' NOT NULL,
	"hide_hours" integer DEFAULT 24 NOT NULL,
	"target" text DEFAULT 'home' NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"starts_at" timestamp with time zone,
	"ends_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "popups_device_check" CHECK ("popups"."device" IN ('both','pc','mobile')),
	CONSTRAINT "popups_target_check" CHECK ("popups"."target" IN ('home','all')),
	CONSTRAINT "popups_hide_hours_check" CHECK ("popups"."hide_hours" > 0)
);
--> statement-breakpoint
CREATE TABLE "product_categories" (
	"product_id" integer NOT NULL,
	"category_id" text NOT NULL,
	"sort" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "product_categories_product_id_category_id_pk" PRIMARY KEY("product_id","category_id")
);
--> statement-breakpoint
CREATE TABLE "product_questions" (
	"id" serial PRIMARY KEY NOT NULL,
	"product_id" integer NOT NULL,
	"customer_id" integer,
	"author_name" text NOT NULL,
	"title" text NOT NULL,
	"content" text NOT NULL,
	"secret" boolean DEFAULT false NOT NULL,
	"answer" text,
	"answered_at" timestamp with time zone,
	"answered_by" integer,
	"status" "review_status" DEFAULT 'visible' NOT NULL,
	"answer_seen_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "product_relations" (
	"product_id" integer NOT NULL,
	"related_id" integer NOT NULL,
	"sort" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "product_relations_product_id_related_id_pk" PRIMARY KEY("product_id","related_id"),
	CONSTRAINT "product_relations_self_check" CHECK ("product_relations"."product_id" <> "product_relations"."related_id")
);
--> statement-breakpoint
CREATE TABLE "product_variants" (
	"id" serial PRIMARY KEY NOT NULL,
	"product_id" integer NOT NULL,
	"kind" text DEFAULT 'option' NOT NULL,
	"option_name" text NOT NULL,
	"option_values" text[] DEFAULT '{}'::text[] NOT NULL,
	"sku" text,
	"stock" integer DEFAULT 0 NOT NULL,
	"track_stock" boolean DEFAULT true NOT NULL,
	"notify_qty" integer DEFAULT 3 NOT NULL,
	"price_delta" integer DEFAULT 0 NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"deleted_at" timestamp with time zone,
	"sort" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "variants_kind_check" CHECK ("product_variants"."kind" IN ('option','supply')),
	CONSTRAINT "variants_supply_price_check" CHECK ("product_variants"."kind" = 'option' OR "product_variants"."price_delta" >= 0)
);
--> statement-breakpoint
CREATE TABLE "products" (
	"id" serial PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"code" text,
	"kind" text DEFAULT 'general' NOT NULL,
	"category_id" text NOT NULL,
	"price" integer NOT NULL,
	"sale_price" integer,
	"description" text DEFAULT '' NOT NULL,
	"image_url" text,
	"images" text[] DEFAULT '{}'::text[] NOT NULL,
	"detail_images" text[] DEFAULT '{}'::text[] NOT NULL,
	"thumb_slides" text[] DEFAULT '{}'::text[] NOT NULL,
	"detail_layout" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"show_detail_top" boolean DEFAULT true NOT NULL,
	"show_detail_bottom" boolean DEFAULT true NOT NULL,
	"tone" text DEFAULT '#EEEEEE' NOT NULL,
	"badges" text[] DEFAULT '{}'::text[] NOT NULL,
	"option_subjects" text[] DEFAULT '{}'::text[] NOT NULL,
	"sale_type" text DEFAULT 'none' NOT NULL,
	"sale_value" integer DEFAULT 0 NOT NULL,
	"sale_start" timestamp with time zone,
	"sale_end" timestamp with time zone,
	"benefit_excluded" boolean DEFAULT false NOT NULL,
	"notice" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"status" "product_status" DEFAULT 'active' NOT NULL,
	"sort" integer DEFAULT 0 NOT NULL,
	"brand" text DEFAULT '' NOT NULL,
	"video_url" text DEFAULT '' NOT NULL,
	"brand_keywords" text DEFAULT '' NOT NULL,
	"keywords" text DEFAULT '' NOT NULL,
	"external_id" text,
	"min_qty" integer DEFAULT 1 NOT NULL,
	"max_qty" integer DEFAULT 0 NOT NULL,
	"coupon_excluded" boolean DEFAULT false NOT NULL,
	"tax_free" boolean DEFAULT false NOT NULL,
	"price_inquiry" boolean DEFAULT false NOT NULL,
	"overseas" boolean DEFAULT false NOT NULL,
	"shipping_type" text DEFAULT 'default' NOT NULL,
	"shipping_extra" integer DEFAULT 0 NOT NULL,
	"admin_memo" text DEFAULT '' NOT NULL,
	"deleted_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "products_external_id_unique" UNIQUE("external_id"),
	CONSTRAINT "products_price_check" CHECK ("products"."price" >= 0 AND ("products"."sale_price" IS NULL OR "products"."sale_price" >= 0)),
	CONSTRAINT "products_sale_price_check" CHECK ("products"."sale_price" IS NULL OR "products"."sale_price" < "products"."price"),
	CONSTRAINT "products_period_sale_check" CHECK (("products"."sale_type" = 'none') OR ("products"."sale_type" = 'amount' AND "products"."sale_value" > 0) OR ("products"."sale_type" = 'percent' AND "products"."sale_value" BETWEEN 1 AND 99)),
	CONSTRAINT "products_option_subjects_check" CHECK (cardinality("products"."option_subjects") <= 6),
	CONSTRAINT "products_qty_check" CHECK ("products"."min_qty" >= 1 AND ("products"."max_qty" = 0 OR "products"."max_qty" >= "products"."min_qty")),
	CONSTRAINT "products_shipping_check" CHECK ("products"."shipping_type" IN ('default','free','extra') AND "products"."shipping_extra" >= 0)
);
--> statement-breakpoint
CREATE TABLE "rate_limits" (
	"key" text PRIMARY KEY NOT NULL,
	"hits" integer NOT NULL,
	"reset_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "restock_alerts" (
	"id" serial PRIMARY KEY NOT NULL,
	"variant_id" integer NOT NULL,
	"customer_id" integer,
	"contact" text NOT NULL,
	"notified_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "review_link_groups" (
	"id" serial PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"category_id" text,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "review_link_products" (
	"group_id" integer NOT NULL,
	"product_id" integer NOT NULL,
	CONSTRAINT "review_link_products_group_id_product_id_pk" PRIMARY KEY("group_id","product_id")
);
--> statement-breakpoint
CREATE TABLE "reviews" (
	"id" serial PRIMARY KEY NOT NULL,
	"product_id" integer NOT NULL,
	"customer_id" integer,
	"order_item_id" integer,
	"author_name" text NOT NULL,
	"option_name" text DEFAULT '' NOT NULL,
	"rating" integer NOT NULL,
	"content" text NOT NULL,
	"images" text[] DEFAULT '{}'::text[] NOT NULL,
	"status" "review_status" DEFAULT 'visible' NOT NULL,
	"best" boolean DEFAULT false NOT NULL,
	"pin" smallint DEFAULT 0 NOT NULL,
	"admin_reply" text,
	"replied_at" timestamp with time zone,
	"replied_by" integer,
	"external_id" text,
	"source" text DEFAULT 'purchase' NOT NULL,
	"moved_from_product_id" integer,
	"import_batch_id" text,
	"hidden_reason" text,
	"edited_at" timestamp with time zone,
	"deleted_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "reviews_order_item_id_unique" UNIQUE("order_item_id"),
	CONSTRAINT "reviews_external_id_unique" UNIQUE("external_id"),
	CONSTRAINT "reviews_rating_check" CHECK ("reviews"."rating" BETWEEN 1 AND 5),
	CONSTRAINT "reviews_pin_check" CHECK ("reviews"."pin" BETWEEN -1 AND 1),
	CONSTRAINT "reviews_source_check" CHECK ("reviews"."source" IN ('purchase','imported')),
	CONSTRAINT "reviews_moved_from_check" CHECK ("reviews"."moved_from_product_id" IS NULL OR ("reviews"."source" = 'purchase' AND "reviews"."moved_from_product_id" <> "reviews"."product_id"))
);
--> statement-breakpoint
CREATE TABLE "search_keywords" (
	"id" serial PRIMARY KEY NOT NULL,
	"word" text NOT NULL,
	"visible" boolean DEFAULT true NOT NULL,
	"sort" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "search_logs" (
	"word" text NOT NULL,
	"day" text NOT NULL,
	"who" text NOT NULL,
	CONSTRAINT "search_logs_word_day_who_pk" PRIMARY KEY("word","day","who")
);
--> statement-breakpoint
CREATE TABLE "shipping_zones" (
	"id" serial PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"zip_from" text NOT NULL,
	"zip_to" text NOT NULL,
	"fee" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "shipping_zones_check" CHECK ("shipping_zones"."fee" >= 0 AND "shipping_zones"."zip_from" <= "shipping_zones"."zip_to")
);
--> statement-breakpoint
CREATE TABLE "shop_secrets" (
	"key" text PRIMARY KEY NOT NULL,
	"value" text NOT NULL,
	"updated_by" integer,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "shop_settings" (
	"id" integer PRIMARY KEY DEFAULT 1 NOT NULL,
	"data" jsonb NOT NULL,
	"updated_by" integer,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "shop_settings_single_row" CHECK ("shop_settings"."id" = 1)
);
--> statement-breakpoint
CREATE TABLE "social_signups" (
	"token_hash" text PRIMARY KEY NOT NULL,
	"provider" text NOT NULL,
	"provider_id" text NOT NULL,
	"email" text DEFAULT '' NOT NULL,
	"name" text DEFAULT '' NOT NULL,
	"phone" text DEFAULT '' NOT NULL,
	"next" text DEFAULT '/' NOT NULL,
	"expires_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "wishlists" (
	"customer_id" integer NOT NULL,
	"product_id" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "wishlists_customer_id_product_id_pk" PRIMARY KEY("customer_id","product_id")
);
--> statement-breakpoint
ALTER TABLE "admin_logs" ADD CONSTRAINT "admin_logs_admin_id_admin_users_id_fk" FOREIGN KEY ("admin_id") REFERENCES "public"."admin_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "admin_password_reset_tokens" ADD CONSTRAINT "admin_password_reset_tokens_admin_id_admin_users_id_fk" FOREIGN KEY ("admin_id") REFERENCES "public"."admin_users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "admin_sessions" ADD CONSTRAINT "admin_sessions_admin_id_admin_users_id_fk" FOREIGN KEY ("admin_id") REFERENCES "public"."admin_users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "benefit_products" ADD CONSTRAINT "benefit_products_benefit_id_benefits_id_fk" FOREIGN KEY ("benefit_id") REFERENCES "public"."benefits"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "benefit_products" ADD CONSTRAINT "benefit_products_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cart_items" ADD CONSTRAINT "cart_items_cart_id_carts_id_fk" FOREIGN KEY ("cart_id") REFERENCES "public"."carts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cart_items" ADD CONSTRAINT "cart_items_variant_id_product_variants_id_fk" FOREIGN KEY ("variant_id") REFERENCES "public"."product_variants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "carts" ADD CONSTRAINT "carts_customer_id_customers_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."customers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "categories" ADD CONSTRAINT "categories_parent_id_categories_id_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."categories"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "category_pins" ADD CONSTRAINT "category_pins_category_id_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."categories"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "category_pins" ADD CONSTRAINT "category_pins_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "claim_items" ADD CONSTRAINT "claim_items_claim_id_claims_id_fk" FOREIGN KEY ("claim_id") REFERENCES "public"."claims"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "claim_items" ADD CONSTRAINT "claim_items_order_item_id_order_items_id_fk" FOREIGN KEY ("order_item_id") REFERENCES "public"."order_items"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "claim_items" ADD CONSTRAINT "claim_items_exchange_variant_id_product_variants_id_fk" FOREIGN KEY ("exchange_variant_id") REFERENCES "public"."product_variants"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "claims" ADD CONSTRAINT "claims_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "claims" ADD CONSTRAINT "claims_customer_id_customers_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."customers"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "claims" ADD CONSTRAINT "claims_handled_by_admin_users_id_fk" FOREIGN KEY ("handled_by") REFERENCES "public"."admin_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "content_pages" ADD CONSTRAINT "content_pages_updated_by_admin_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."admin_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "coupon_products" ADD CONSTRAINT "coupon_products_coupon_id_coupons_id_fk" FOREIGN KEY ("coupon_id") REFERENCES "public"."coupons"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "coupon_products" ADD CONSTRAINT "coupon_products_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "customer_addresses" ADD CONSTRAINT "customer_addresses_customer_id_customers_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."customers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "customer_coupons" ADD CONSTRAINT "customer_coupons_coupon_id_coupons_id_fk" FOREIGN KEY ("coupon_id") REFERENCES "public"."coupons"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "customer_coupons" ADD CONSTRAINT "customer_coupons_customer_id_customers_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."customers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "customer_coupons" ADD CONSTRAINT "customer_coupons_used_order_id_orders_id_fk" FOREIGN KEY ("used_order_id") REFERENCES "public"."orders"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "customer_coupons" ADD CONSTRAINT "customer_coupons_issued_by_admin_users_id_fk" FOREIGN KEY ("issued_by") REFERENCES "public"."admin_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "customer_sessions" ADD CONSTRAINT "customer_sessions_customer_id_customers_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."customers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "customers" ADD CONSTRAINT "customers_grade_id_customer_grades_id_fk" FOREIGN KEY ("grade_id") REFERENCES "public"."customer_grades"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "detail_blocks" ADD CONSTRAINT "detail_blocks_updated_by_admin_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."admin_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "detail_stickers" ADD CONSTRAINT "detail_stickers_created_by_admin_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."admin_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "detail_templates" ADD CONSTRAINT "detail_templates_created_by_admin_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."admin_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "home_section_products" ADD CONSTRAINT "home_section_products_section_id_home_sections_id_fk" FOREIGN KEY ("section_id") REFERENCES "public"."home_sections"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "home_section_products" ADD CONSTRAINT "home_section_products_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inquiries" ADD CONSTRAINT "inquiries_customer_id_customers_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."customers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inquiries" ADD CONSTRAINT "inquiries_answered_by_admin_users_id_fk" FOREIGN KEY ("answered_by") REFERENCES "public"."admin_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mail_logs" ADD CONSTRAINT "mail_logs_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "order_exchange_items" ADD CONSTRAINT "order_exchange_items_exchange_id_order_exchanges_id_fk" FOREIGN KEY ("exchange_id") REFERENCES "public"."order_exchanges"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "order_exchanges" ADD CONSTRAINT "order_exchanges_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "order_exchanges" ADD CONSTRAINT "order_exchanges_admin_id_admin_users_id_fk" FOREIGN KEY ("admin_id") REFERENCES "public"."admin_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_exchange_id_order_exchanges_id_fk" FOREIGN KEY ("exchange_id") REFERENCES "public"."order_exchanges"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "order_status_history" ADD CONSTRAINT "order_status_history_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "order_status_history" ADD CONSTRAINT "order_status_history_admin_id_admin_users_id_fk" FOREIGN KEY ("admin_id") REFERENCES "public"."admin_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_customer_id_customers_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."customers"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_customer_coupon_id_customer_coupons_id_fk" FOREIGN KEY ("customer_coupon_id") REFERENCES "public"."customer_coupons"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "password_reset_tokens" ADD CONSTRAINT "password_reset_tokens_customer_id_customers_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."customers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_attempts" ADD CONSTRAINT "payment_attempts_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_attempts" ADD CONSTRAINT "payment_attempts_payment_request_id_payment_requests_id_fk" FOREIGN KEY ("payment_request_id") REFERENCES "public"."payment_requests"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_cancels" ADD CONSTRAINT "payment_cancels_payment_id_payments_id_fk" FOREIGN KEY ("payment_id") REFERENCES "public"."payments"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_cancels" ADD CONSTRAINT "payment_cancels_admin_id_admin_users_id_fk" FOREIGN KEY ("admin_id") REFERENCES "public"."admin_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_events" ADD CONSTRAINT "payment_events_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_events" ADD CONSTRAINT "payment_events_payment_id_payments_id_fk" FOREIGN KEY ("payment_id") REFERENCES "public"."payments"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_events" ADD CONSTRAINT "payment_events_attempt_id_payment_attempts_id_fk" FOREIGN KEY ("attempt_id") REFERENCES "public"."payment_attempts"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_requests" ADD CONSTRAINT "payment_requests_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_requests" ADD CONSTRAINT "payment_requests_admin_id_admin_users_id_fk" FOREIGN KEY ("admin_id") REFERENCES "public"."admin_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payments" ADD CONSTRAINT "payments_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payments" ADD CONSTRAINT "payments_payment_attempt_id_payment_attempts_id_fk" FOREIGN KEY ("payment_attempt_id") REFERENCES "public"."payment_attempts"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "point_ledger" ADD CONSTRAINT "point_ledger_customer_id_customers_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."customers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "point_ledger" ADD CONSTRAINT "point_ledger_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "point_ledger" ADD CONSTRAINT "point_ledger_admin_id_admin_users_id_fk" FOREIGN KEY ("admin_id") REFERENCES "public"."admin_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "product_categories" ADD CONSTRAINT "product_categories_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "product_categories" ADD CONSTRAINT "product_categories_category_id_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."categories"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "product_questions" ADD CONSTRAINT "product_questions_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "product_questions" ADD CONSTRAINT "product_questions_customer_id_customers_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."customers"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "product_questions" ADD CONSTRAINT "product_questions_answered_by_admin_users_id_fk" FOREIGN KEY ("answered_by") REFERENCES "public"."admin_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "product_relations" ADD CONSTRAINT "product_relations_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "product_relations" ADD CONSTRAINT "product_relations_related_id_products_id_fk" FOREIGN KEY ("related_id") REFERENCES "public"."products"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "product_variants" ADD CONSTRAINT "product_variants_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "products" ADD CONSTRAINT "products_category_id_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."categories"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "restock_alerts" ADD CONSTRAINT "restock_alerts_variant_id_product_variants_id_fk" FOREIGN KEY ("variant_id") REFERENCES "public"."product_variants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "restock_alerts" ADD CONSTRAINT "restock_alerts_customer_id_customers_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."customers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "review_link_groups" ADD CONSTRAINT "review_link_groups_category_id_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."categories"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "review_link_products" ADD CONSTRAINT "review_link_products_group_id_review_link_groups_id_fk" FOREIGN KEY ("group_id") REFERENCES "public"."review_link_groups"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "review_link_products" ADD CONSTRAINT "review_link_products_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reviews" ADD CONSTRAINT "reviews_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reviews" ADD CONSTRAINT "reviews_customer_id_customers_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."customers"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reviews" ADD CONSTRAINT "reviews_order_item_id_order_items_id_fk" FOREIGN KEY ("order_item_id") REFERENCES "public"."order_items"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reviews" ADD CONSTRAINT "reviews_replied_by_admin_users_id_fk" FOREIGN KEY ("replied_by") REFERENCES "public"."admin_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reviews" ADD CONSTRAINT "reviews_moved_from_product_id_products_id_fk" FOREIGN KEY ("moved_from_product_id") REFERENCES "public"."products"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shop_secrets" ADD CONSTRAINT "shop_secrets_updated_by_admin_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."admin_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shop_settings" ADD CONSTRAINT "shop_settings_updated_by_admin_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."admin_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wishlists" ADD CONSTRAINT "wishlists_customer_id_customers_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."customers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wishlists" ADD CONSTRAINT "wishlists_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "admin_logs_target_idx" ON "admin_logs" USING btree ("target");--> statement-breakpoint
CREATE INDEX "admin_logs_admin_idx" ON "admin_logs" USING btree ("admin_id","created_at");--> statement-breakpoint
CREATE INDEX "admin_logs_created_idx" ON "admin_logs" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "admin_password_reset_admin_idx" ON "admin_password_reset_tokens" USING btree ("admin_id","created_at");--> statement-breakpoint
CREATE INDEX "admin_sessions_admin_idx" ON "admin_sessions" USING btree ("admin_id");--> statement-breakpoint
CREATE INDEX "banners_position_idx" ON "banners" USING btree ("position","active","sort_order");--> statement-breakpoint
CREATE INDEX "benefit_products_product_idx" ON "benefit_products" USING btree ("product_id");--> statement-breakpoint
CREATE UNIQUE INDEX "cart_items_cart_variant_uq" ON "cart_items" USING btree ("cart_id","variant_id");--> statement-breakpoint
CREATE UNIQUE INDEX "carts_customer_uq" ON "carts" USING btree ("customer_id");--> statement-breakpoint
CREATE INDEX "category_pins_product_idx" ON "category_pins" USING btree ("product_id");--> statement-breakpoint
CREATE INDEX "claim_items_order_item_idx" ON "claim_items" USING btree ("order_item_id");--> statement-breakpoint
CREATE INDEX "claims_order_idx" ON "claims" USING btree ("order_id");--> statement-breakpoint
CREATE INDEX "claims_status_idx" ON "claims" USING btree ("status","created_at");--> statement-breakpoint
CREATE INDEX "claims_customer_idx" ON "claims" USING btree ("customer_id","created_at");--> statement-breakpoint
CREATE INDEX "cron_runs_job_idx" ON "cron_runs" USING btree ("job","started_at");--> statement-breakpoint
CREATE INDEX "customer_addresses_customer_idx" ON "customer_addresses" USING btree ("customer_id","last_used_at");--> statement-breakpoint
CREATE UNIQUE INDEX "customer_addresses_default_uq" ON "customer_addresses" USING btree ("customer_id") WHERE "customer_addresses"."is_default";--> statement-breakpoint
CREATE UNIQUE INDEX "customer_coupons_issue_uq" ON "customer_coupons" USING btree ("coupon_id","customer_id","ref","seq");--> statement-breakpoint
CREATE INDEX "customer_coupons_customer_idx" ON "customer_coupons" USING btree ("customer_id");--> statement-breakpoint
CREATE INDEX "customer_coupons_order_idx" ON "customer_coupons" USING btree ("used_order_id");--> statement-breakpoint
CREATE UNIQUE INDEX "customer_grades_name_uq" ON "customer_grades" USING btree ("name");--> statement-breakpoint
CREATE INDEX "customer_sessions_customer_idx" ON "customer_sessions" USING btree ("customer_id");--> statement-breakpoint
CREATE INDEX "faqs_category_idx" ON "faqs" USING btree ("category","sort_order");--> statement-breakpoint
CREATE INDEX "home_section_products_product_idx" ON "home_section_products" USING btree ("product_id");--> statement-breakpoint
CREATE INDEX "inquiries_customer_idx" ON "inquiries" USING btree ("customer_id","created_at");--> statement-breakpoint
CREATE INDEX "inquiries_unanswered_idx" ON "inquiries" USING btree ("answered_at","created_at");--> statement-breakpoint
CREATE INDEX "mail_logs_order_idx" ON "mail_logs" USING btree ("order_id");--> statement-breakpoint
CREATE INDEX "mail_logs_created_idx" ON "mail_logs" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "notices_list_idx" ON "notices" USING btree ("active","pinned","created_at");--> statement-breakpoint
CREATE INDEX "order_exchange_items_exchange_idx" ON "order_exchange_items" USING btree ("exchange_id");--> statement-breakpoint
CREATE INDEX "order_exchanges_order_idx" ON "order_exchanges" USING btree ("order_id");--> statement-breakpoint
CREATE UNIQUE INDEX "order_exchanges_request_key_uq" ON "order_exchanges" USING btree ("request_key");--> statement-breakpoint
CREATE INDEX "order_items_order_idx" ON "order_items" USING btree ("order_id");--> statement-breakpoint
CREATE INDEX "order_items_tracking_idx" ON "order_items" USING btree ("tracking_no");--> statement-breakpoint
CREATE INDEX "order_items_reserve_idx" ON "order_items" USING btree ("variant_id","stock_used","status");--> statement-breakpoint
CREATE INDEX "order_status_history_order_idx" ON "order_status_history" USING btree ("order_id");--> statement-breakpoint
CREATE INDEX "orders_status_expires_idx" ON "orders" USING btree ("status","expires_at");--> statement-breakpoint
CREATE INDEX "orders_phone_idx" ON "orders" USING btree ("orderer_phone");--> statement-breakpoint
CREATE INDEX "orders_created_idx" ON "orders" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "orders_customer_idx" ON "orders" USING btree ("customer_id","created_at");--> statement-breakpoint
CREATE INDEX "orders_status_created_idx" ON "orders" USING btree ("status","created_at");--> statement-breakpoint
CREATE INDEX "password_reset_customer_idx" ON "password_reset_tokens" USING btree ("customer_id","created_at");--> statement-breakpoint
CREATE INDEX "payment_attempts_order_idx" ON "payment_attempts" USING btree ("order_id","created_at");--> statement-breakpoint
CREATE INDEX "payment_cancels_payment_idx" ON "payment_cancels" USING btree ("payment_id");--> statement-breakpoint
CREATE UNIQUE INDEX "payment_events_key_uq" ON "payment_events" USING btree ("provider","event_key");--> statement-breakpoint
CREATE INDEX "payment_events_order_idx" ON "payment_events" USING btree ("order_id");--> statement-breakpoint
CREATE INDEX "payment_requests_order_idx" ON "payment_requests" USING btree ("order_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "payment_requests_open_uq" ON "payment_requests" USING btree ("order_id") WHERE "payment_requests"."status" = 'open';--> statement-breakpoint
CREATE INDEX "payments_order_idx" ON "payments" USING btree ("order_id");--> statement-breakpoint
CREATE UNIQUE INDEX "payments_provider_key_uq" ON "payments" USING btree ("provider","payment_key");--> statement-breakpoint
CREATE INDEX "point_ledger_customer_idx" ON "point_ledger" USING btree ("customer_id","created_at");--> statement-breakpoint
CREATE INDEX "point_ledger_ref_idx" ON "point_ledger" USING btree ("customer_id","ref");--> statement-breakpoint
CREATE INDEX "product_categories_category_idx" ON "product_categories" USING btree ("category_id");--> statement-breakpoint
CREATE INDEX "product_questions_product_idx" ON "product_questions" USING btree ("product_id","created_at");--> statement-breakpoint
CREATE INDEX "product_questions_customer_idx" ON "product_questions" USING btree ("customer_id","created_at");--> statement-breakpoint
CREATE INDEX "product_questions_unanswered_idx" ON "product_questions" USING btree ("answered_at","created_at");--> statement-breakpoint
CREATE INDEX "product_relations_related_idx" ON "product_relations" USING btree ("related_id");--> statement-breakpoint
CREATE UNIQUE INDEX "variants_product_option_uq" ON "product_variants" USING btree ("product_id","kind","option_name");--> statement-breakpoint
CREATE INDEX "products_category_idx" ON "products" USING btree ("category_id");--> statement-breakpoint
CREATE INDEX "products_brand_idx" ON "products" USING btree ("brand");--> statement-breakpoint
CREATE UNIQUE INDEX "products_code_uq" ON "products" USING btree ("code");--> statement-breakpoint
CREATE UNIQUE INDEX "restock_alerts_uq" ON "restock_alerts" USING btree ("variant_id","contact");--> statement-breakpoint
CREATE INDEX "restock_alerts_pending_idx" ON "restock_alerts" USING btree ("variant_id","notified_at");--> statement-breakpoint
CREATE INDEX "review_link_products_product_idx" ON "review_link_products" USING btree ("product_id");--> statement-breakpoint
CREATE INDEX "reviews_status_created_idx" ON "reviews" USING btree ("status","created_at");--> statement-breakpoint
CREATE INDEX "reviews_product_idx" ON "reviews" USING btree ("product_id","status");--> statement-breakpoint
CREATE INDEX "reviews_import_batch_idx" ON "reviews" USING btree ("import_batch_id");--> statement-breakpoint
CREATE INDEX "reviews_created_idx" ON "reviews" USING btree ("created_at","id");--> statement-breakpoint
CREATE INDEX "reviews_customer_idx" ON "reviews" USING btree ("customer_id");--> statement-breakpoint
CREATE UNIQUE INDEX "search_keywords_word_uq" ON "search_keywords" USING btree ("word");--> statement-breakpoint
CREATE INDEX "search_logs_day_idx" ON "search_logs" USING btree ("day");--> statement-breakpoint
CREATE INDEX "shipping_zones_range_idx" ON "shipping_zones" USING btree ("zip_from","zip_to");--> statement-breakpoint
CREATE INDEX "wishlists_product_idx" ON "wishlists" USING btree ("product_id","created_at");