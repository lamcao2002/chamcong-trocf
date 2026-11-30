CREATE TYPE "public"."inventory_location" AS ENUM('kho', 'quay');--> statement-breakpoint
CREATE TYPE "public"."inventory_move_type" AS ENUM('nhap_kho', 'lay_tu_kho', 'kiem_kho', 'kiem_quay', 'sua_danh_muc');--> statement-breakpoint
CREATE TYPE "public"."inventory_request_type" AS ENUM('nhap_kho', 'lay_tu_kho');--> statement-breakpoint
CREATE TABLE "inventory_moves" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"item_id" uuid,
	"item_name" text NOT NULL,
	"kind" "inventory_kind" NOT NULL,
	"type" "inventory_move_type" NOT NULL,
	"stock_delta" numeric(12, 2) DEFAULT 0 NOT NULL,
	"counter_delta" numeric(12, 2) DEFAULT 0 NOT NULL,
	"stock_after" numeric(12, 2) NOT NULL,
	"counter_after" numeric(12, 2),
	"by" uuid,
	"request_id" uuid,
	"report_id" uuid,
	"note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "inventory_moves" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "inventory_request_lines" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"request_id" uuid NOT NULL,
	"item_id" uuid,
	"name" text NOT NULL,
	"unit" text NOT NULL,
	"counter_unit" text NOT NULL,
	"per_unit" numeric(12, 2) NOT NULL,
	"quantity" numeric(12, 2) NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
ALTER TABLE "inventory_request_lines" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "inventory_requests" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"employee_id" uuid NOT NULL,
	"type" "inventory_request_type" NOT NULL,
	"status" "request_status" DEFAULT 'pending' NOT NULL,
	"note" text,
	"decided_by" uuid,
	"decided_at" timestamp with time zone,
	"decision_note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "inventory_requests" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "inventory_reports" DROP CONSTRAINT "inventory_reports_punch_sheet_unique";--> statement-breakpoint
ALTER TABLE "inventory_items" ADD COLUMN "counter_unit" text;--> statement-breakpoint
ALTER TABLE "inventory_items" ADD COLUMN "per_unit" numeric(12, 2);--> statement-breakpoint
ALTER TABLE "inventory_items" ADD COLUMN "counter_quantity" numeric(12, 2) DEFAULT 0 NOT NULL;--> statement-breakpoint
-- Nguyên liệu có sẵn: số hiện có thành số kho, quầy dùng cùng đơn vị (hệ số 1) tới khi quản lý sửa
UPDATE "inventory_items" SET "counter_unit" = "unit", "per_unit" = 1 WHERE "kind" = 'nguyen_lieu';--> statement-breakpoint
ALTER TABLE "inventory_report_lines" ADD COLUMN "used" numeric(12, 2);--> statement-breakpoint
ALTER TABLE "inventory_reports" ADD COLUMN "location" "inventory_location" DEFAULT 'kho' NOT NULL;--> statement-breakpoint
ALTER TABLE "inventory_moves" ADD CONSTRAINT "inventory_moves_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inventory_moves" ADD CONSTRAINT "inventory_moves_item_id_inventory_items_id_fk" FOREIGN KEY ("item_id") REFERENCES "public"."inventory_items"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inventory_moves" ADD CONSTRAINT "inventory_moves_by_employees_id_fk" FOREIGN KEY ("by") REFERENCES "public"."employees"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inventory_moves" ADD CONSTRAINT "inventory_moves_request_id_inventory_requests_id_fk" FOREIGN KEY ("request_id") REFERENCES "public"."inventory_requests"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inventory_moves" ADD CONSTRAINT "inventory_moves_report_id_inventory_reports_id_fk" FOREIGN KEY ("report_id") REFERENCES "public"."inventory_reports"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inventory_request_lines" ADD CONSTRAINT "inventory_request_lines_request_id_inventory_requests_id_fk" FOREIGN KEY ("request_id") REFERENCES "public"."inventory_requests"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inventory_request_lines" ADD CONSTRAINT "inventory_request_lines_item_id_inventory_items_id_fk" FOREIGN KEY ("item_id") REFERENCES "public"."inventory_items"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inventory_requests" ADD CONSTRAINT "inventory_requests_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inventory_requests" ADD CONSTRAINT "inventory_requests_employee_id_employees_id_fk" FOREIGN KEY ("employee_id") REFERENCES "public"."employees"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inventory_requests" ADD CONSTRAINT "inventory_requests_decided_by_employees_id_fk" FOREIGN KEY ("decided_by") REFERENCES "public"."employees"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "inventory_moves_company_created_idx" ON "inventory_moves" USING btree ("company_id","created_at");--> statement-breakpoint
CREATE INDEX "inventory_moves_item_idx" ON "inventory_moves" USING btree ("item_id","created_at");--> statement-breakpoint
CREATE INDEX "inventory_request_lines_request_idx" ON "inventory_request_lines" USING btree ("request_id");--> statement-breakpoint
CREATE INDEX "inventory_requests_company_status_idx" ON "inventory_requests" USING btree ("company_id","status","created_at");--> statement-breakpoint
CREATE INDEX "inventory_requests_employee_idx" ON "inventory_requests" USING btree ("employee_id","created_at");--> statement-breakpoint
ALTER TABLE "inventory_reports" ADD CONSTRAINT "inventory_reports_punch_sheet_location_unique" UNIQUE("punch_in_id","sheet_id","location");--> statement-breakpoint
ALTER TABLE "inventory_items" ADD CONSTRAINT "inventory_items_ingredient_units" CHECK ("inventory_items"."kind" = 'vat_dung' or ("inventory_items"."counter_unit" is not null and "inventory_items"."per_unit" > 0));