export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[];

export type Database = {
  public: {
    Tables: {
      profiles: {
        Row: {
          id: string;
          full_name: string;
          phone_e164: string | null;
          role: "attendee" | "organizer" | "usher" | "admin" | "chief_admin";
          status: "active" | "suspended" | "locked";
          admin_previous_role: "attendee" | "organizer" | "usher" | null;
          must_change_password: boolean;
          organizer_code: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id: string;
          full_name: string;
          phone_e164?: string | null;
          role?: "attendee" | "organizer" | "usher" | "admin" | "chief_admin";
          status?: "active" | "suspended" | "locked";
          admin_previous_role?: "attendee" | "organizer" | "usher" | null;
          must_change_password?: boolean;
          organizer_code?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: Partial<Database["public"]["Tables"]["profiles"]["Insert"]>;
        Relationships: [];
      };
      site_contact_settings: {
        Row: {
          id: number;
          support_email: string;
          whatsapp_phone: string;
          instagram_url: string | null;
          x_url: string | null;
          tiktok_url: string | null;
          updated_at: string;
          updated_by: string | null;
        };
        Insert: {
          id?: number;
          support_email?: string;
          whatsapp_phone?: string;
          instagram_url?: string | null;
          x_url?: string | null;
          tiktok_url?: string | null;
          updated_at?: string;
          updated_by?: string | null;
        };
        Update: Partial<Database["public"]["Tables"]["site_contact_settings"]["Insert"]>;
        Relationships: [
          {
            foreignKeyName: "site_contact_settings_updated_by_fkey";
            columns: ["updated_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      organizer_payout_accounts: {
        Row: {
          id: string;
          organizer_id: string;
          legal_entity_type: "individual" | "registered_business";
          legal_name: string;
          nin_or_reg_number: string;
          ura_tin: string | null;
          kyc_status: "pending" | "verified" | "rejected" | "suspended";
          payout_destination_status: "not_submitted" | "pending" | "verified" | "rejected";
          payout_country: "UG" | "NG";
          payout_destination_type: "bank" | "mtn_momo" | "airtel_momo" | "paypal" | null;
          payout_account_name: string | null;
          payout_name_match_score: number | null;
          beneficial_ownership_uri: string | null;
          kyc_submitted_at: string | null;
          kyc_closed_at: string | null;
          kyc_retention_until: string | null;
          payout_bank_code: string | null;
          payout_branch_code: string | null;
          payout_business_email: string | null;
          payout_business_mobile: string | null;
          payout_account_masked: string | null;
          payout_destination_ciphertext: string | null;
          payout_destination_iv: string | null;
          payout_destination_auth_tag: string | null;
          identity_number_ciphertext: string | null;
          identity_number_iv: string | null;
          identity_number_auth_tag: string | null;
          ura_tin_ciphertext: string | null;
          ura_tin_iv: string | null;
          ura_tin_auth_tag: string | null;
          subaccount_provisioning_status: "not_started" | "in_progress" | "completed" | "failed";
          verified_at: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: Pick<
          Database["public"]["Tables"]["organizer_payout_accounts"]["Row"],
          "organizer_id" | "legal_entity_type" | "legal_name" | "nin_or_reg_number"
        > & Partial<
          Omit<
            Database["public"]["Tables"]["organizer_payout_accounts"]["Row"],
            "id" | "created_at" | "updated_at" | "organizer_id" | "legal_entity_type" | "legal_name" | "nin_or_reg_number"
          >
        >;
        Update: Partial<
          Database["public"]["Tables"]["organizer_payout_accounts"]["Insert"]
        >;
        Relationships: [];
      };
      usher_assignments: {
        Row: {
          id: string;
          organizer_id: string;
          usher_id: string;
          event_id: string | null;
          status: "pending" | "active" | "revoked";
          created_at: string;
          revoked_at: string | null;
        };
        Insert: Omit<
          Database["public"]["Tables"]["usher_assignments"]["Row"],
          "id" | "created_at"
        > & { id?: string; created_at?: string };
        Update: Partial<
          Database["public"]["Tables"]["usher_assignments"]["Insert"]
        >;
        Relationships: [];
      };
      events: {
        Row: {
          id: string;
          organizer_id: string;
          name: string;
          description: string | null;
          venue: string;
          banner_image_url: string | null;
          additional_image_urls: string[];
          location_map_url: string | null;
          starts_at: string;
          ends_at: string | null;
          keyword: string | null;
          category: "concert" | "festival" | "match" | "travels" | null;
          status: "draft" | "active" | "suspended" | "completed" | "cancelled";
          currency: string;
          gateway_fee_bearer: "organizer" | "buyer";
          created_at: string;
          updated_at: string;
          activated_at: string | null;
        };
        Insert: Omit<
          Database["public"]["Tables"]["events"]["Row"],
          "id" | "created_at" | "updated_at" | "gateway_fee_bearer" | "banner_image_url" | "additional_image_urls" | "location_map_url" | "category"
        > & {
          id?: string;
          created_at?: string;
          updated_at?: string;
          gateway_fee_bearer?: "organizer" | "buyer";
          banner_image_url?: string | null;
          additional_image_urls?: string[];
          location_map_url?: string | null;
          category?: "concert" | "festival" | "match" | "travels" | null;
        };
        Update: Partial<Database["public"]["Tables"]["events"]["Insert"]>;
        Relationships: [];
      };
      ticket_types: {
        Row: {
          id: string;
          event_id: string;
          name: string;
          description: string | null;
          price_ugx: number;
          capacity: number;
          status: "active" | "paused";
          created_at: string;
          updated_at: string;
        };
        Insert: Omit<
          Database["public"]["Tables"]["ticket_types"]["Row"],
          "id" | "created_at" | "updated_at"
        > & { id?: string; created_at?: string; updated_at?: string };
        Update: Partial<
          Database["public"]["Tables"]["ticket_types"]["Insert"]
        >;
        Relationships: [];
      };
      orders: {
        Row: {
          id: string;
          order_reference: string;
          attendee_id: string | null;
          event_id: string;
          buyer_phone_e164: string;
          buyer_name: string | null;
          security_code_hash: string;
          status:
            | "pending"
            | "paid"
            | "failed"
            | "expired"
            | "disputed"
            | "partially_refunded"
            | "refunded";
          subtotal_ugx: number;
          platform_fee_ugx: number;
          organizer_share_ugx: number;
          provider_fee_ugx: number;
          total_paid_ugx: number;
          idempotency_key: string | null;
          idempotency_request_hash: string | null;
          expires_at: string;
          fee_bearer: "buyer" | "organizer";
          disclosed_seller_name: string;
          created_at: string;
          paid_at: string | null;
          updated_at: string;
        };
        Insert: Omit<
          Database["public"]["Tables"]["orders"]["Row"],
          "id" | "created_at" | "updated_at" | "attendee_id"
        > & {
          id?: string;
          created_at?: string;
          updated_at?: string;
          attendee_id?: string | null;
        };
        Update: Partial<Database["public"]["Tables"]["orders"]["Insert"]>;
        Relationships: [];
      };
      order_items: {
        Row: {
          id: string;
          order_id: string | null;
          ticket_type_id: string;
          quantity: number;
          unit_price_ugx: number;
          line_total_ugx: number;
        };
        Insert: Omit<
          Database["public"]["Tables"]["order_items"]["Row"],
          "id"
        > & { id?: string };
        Update: Partial<Database["public"]["Tables"]["order_items"]["Insert"]>;
        Relationships: [];
      };
      payment_transactions: {
        Row: {
          id: string;
          order_id: string | null;
          provider: string;
          provider_transaction_id: string | null;
          provider_reference: string | null;
          amount_ugx: number;
          status:
            | "initiated"
            | "pending"
            | "succeeded"
            | "failed"
            | "disputed"
            | "reversed"
            | "refunded";
          settlement_status:
            | "pending_t1"
            | "settled_split"
            | "failed_transfer"
            | "held_dispute"
            | "pesapal_pending_settlement"
            | "merchant_settled"
            | "organizer_payout_pending"
            | "organizer_paid";
          callback_payload: Json | null;
          created_at: string;
          updated_at: string;
          confirmed_at: string | null;
          settled_at: string | null;
          settlement_reference: string | null;
          kind: "ticket_sale" | "ticket_replacement";
          replacement_id: string | null;
          provider_confirmation_code: string | null;
          provider_checkout_url: string | null;
        };
        Insert: Omit<
          Database["public"]["Tables"]["payment_transactions"]["Row"],
          | "id"
          | "created_at"
          | "updated_at"
          | "settled_at"
          | "settlement_reference"
          | "provider_confirmation_code"
          | "provider_checkout_url"
        > & { id?: string; created_at?: string; updated_at?: string };
        Update: Partial<Database["public"]["Tables"]["payment_transactions"]["Row"]>;
        Relationships: [];
      };
      tickets: {
        Row: {
          id: string;
          ticket_code: string;
          short_code: string;
          order_id: string;
          order_item_id: string;
          event_id: string;
          ticket_type_id: string;
          holder_phone_e164: string;
          status: "active" | "used" | "replaced" | "refunded" | "cancelled";
          replaced_by_ticket_id: string | null;
          created_at: string;
          used_at: string | null;
          updated_at: string;
        };
        Insert: Omit<
          Database["public"]["Tables"]["tickets"]["Row"],
          "id" | "created_at" | "updated_at"
        > & { id?: string; created_at?: string; updated_at?: string };
        Update: Partial<Database["public"]["Tables"]["tickets"]["Insert"]>;
        Relationships: [];
      };
      check_ins: {
        Row: {
          id: string;
          ticket_id: string | null;
          event_id: string;
          usher_id: string | null;
          channel: "web" | "qr";
          result: "valid" | "already_used" | "not_found" | "unauthorized" | "system_error";
          request_id: string | null;
          created_at: string;
        };
        Insert: Omit<
          Database["public"]["Tables"]["check_ins"]["Row"],
          "id" | "created_at"
        > & { id?: string; created_at?: string };
        Update: never;
        Relationships: [];
      };
      ticket_replacements: {
        Row: {
          id: string;
          old_ticket_id: string;
          new_ticket_id: string | null;
          requested_phone_e164: string;
          fee_ugx: number;
          payment_transaction_id: string | null;
          status: "requested" | "fee_pending" | "completed" | "rejected" | "failed";
          created_at: string;
          completed_at: string | null;
          expires_at: string | null;
          payer_phone_e164: string | null;
          channel: string | null;
        };
        Insert: Omit<
          Database["public"]["Tables"]["ticket_replacements"]["Row"],
          "id" | "created_at"
        > & { id?: string; created_at?: string };
        Update: Partial<
          Database["public"]["Tables"]["ticket_replacements"]["Insert"]
        >;
        Relationships: [];
      };
      ledger_entries: {
        Row: {
          id: string;
          event_id: string | null;
          order_id: string | null;
          owner_type: "organizer" | "platform";
          owner_id: string | null;
          entry_type:
            | "sale_split_credit"
            | "agency_commission"
            | "provider_fee"
            | "provider_fee_recovery"
            | "agency_commission_refund"
            | "provider_fee_refund"
            | "dispute_debit"
            | "refund_debit"
            | "offset_adjustment"
            | "replacement_fee_credit"
            | "organizer_payout";
          amount_ugx: number;
          reference_type: string;
          reference_id: string;
          created_at: string;
        };
        Insert: Omit<
          Database["public"]["Tables"]["ledger_entries"]["Row"],
          "id" | "created_at"
        > & { id?: string; created_at?: string };
        Update: never;
        Relationships: [];
      };
      payment_refund_requests: {
        Row: {
          id: string;
          payment_transaction_id: string;
          order_id: string;
          requester_id: string;
          amount_ugx: number;
          reason: string;
          status: "pending" | "submitted" | "completed" | "failed";
          provider_reference: string | null;
          created_at: string;
          updated_at: string;
          completed_at: string | null;
        };
        Insert: Pick<
          Database["public"]["Tables"]["payment_refund_requests"]["Row"],
          "payment_transaction_id" | "order_id" | "requester_id" | "amount_ugx" | "reason"
        > & Partial<
          Omit<
            Database["public"]["Tables"]["payment_refund_requests"]["Row"],
            "id" | "payment_transaction_id" | "order_id" | "requester_id" | "amount_ugx" | "reason"
          >
        >;
        Update: Partial<Database["public"]["Tables"]["payment_refund_requests"]["Row"]>;
        Relationships: [];
      };
      kyc_documents: {
        Row: {
          id: string;
          organizer_id: string;
          submission_id: string;
          doc_type: string;
          object_path: string;
          mime_type: string;
          byte_size: number;
          status: "submitted" | "rejected" | "verified" | "purged";
          submitted_at: string;
          purge_at: string | null;
          purged_at: string | null;
          reviewed_at: string | null;
          reviewed_by: string | null;
          review_note: string | null;
        };
        Insert: Pick<
          Database["public"]["Tables"]["kyc_documents"]["Row"],
          "organizer_id" | "submission_id" | "doc_type" | "object_path" | "mime_type" | "byte_size"
        > & Partial<
          Omit<
            Database["public"]["Tables"]["kyc_documents"]["Row"],
            "id" | "organizer_id" | "submission_id" | "doc_type" | "object_path" | "mime_type" | "byte_size"
          >
        >;
        Update: Partial<Database["public"]["Tables"]["kyc_documents"]["Insert"]>;
        Relationships: [];
      };
      event_payouts: {
        Row: {
          id: string;
          event_id: string;
          organizer_id: string;
          gross_amount_ugx: number;
          pesapal_fee_ugx: number;
          payout_amount_ugx: number;
          pesapal_settlement_reference: string;
          organizer_transfer_reference: string | null;
          status: "awaiting_second_confirmation" | "approved" | "paid";
          requested_by: string;
          requested_at: string;
          confirmed_by: string | null;
          confirmed_at: string | null;
        };
        Insert: Omit<
          Database["public"]["Tables"]["event_payouts"]["Row"],
          "id" | "requested_at"
        > & { id?: string; requested_at?: string };
        Update: Partial<Database["public"]["Tables"]["event_payouts"]["Insert"]>;
        Relationships: [];
      };
      event_postponement_requests: {
        Row: {
          id: string;
          event_id: string;
          organizer_id: string;
          previous_starts_at: string;
          requested_starts_at: string;
          reason: string;
          status: "pending" | "approved" | "rejected";
          created_at: string;
          reviewed_at: string | null;
          reviewed_by: string | null;
          review_note: string | null;
        };
        Insert: Omit<
          Database["public"]["Tables"]["event_postponement_requests"]["Row"],
          "id" | "created_at" | "reviewed_at" | "reviewed_by" | "review_note"
        > & {
          id?: string;
          created_at?: string;
          reviewed_at?: string | null;
          reviewed_by?: string | null;
          review_note?: string | null;
        };
        Update: Partial<Database["public"]["Tables"]["event_postponement_requests"]["Insert"]>;
        Relationships: [];
      };
      event_postponement_notifications: {
        Row: {
          id: string;
          request_id: string;
          event_id: string;
          attendee_id: string;
          previous_starts_at: string;
          new_starts_at: string;
          created_at: string;
        };
        Insert: Omit<
          Database["public"]["Tables"]["event_postponement_notifications"]["Row"],
          "id" | "created_at"
        > & { id?: string; created_at?: string };
        Update: never;
        Relationships: [];
      };
      organizer_payout_requests: {
        Row: {
          id: string;
          organizer_id: string;
          event_id: string;
          request_id: string;
          requested_at: string;
        };
        Insert: Omit<
          Database["public"]["Tables"]["organizer_payout_requests"]["Row"],
          "id" | "requested_at"
        > & { id?: string; requested_at?: string };
        Update: Partial<Database["public"]["Tables"]["organizer_payout_requests"]["Insert"]>;
        Relationships: [];
      };
      system_notifications: {
        Row: {
          id: string;
          severity: string;
          category: string;
          event_id: string | null;
          dedupe_key: string | null;
          message: string;
          status: string;
          created_at: string;
          resolved_at: string | null;
        };
        Insert: Omit<
          Database["public"]["Tables"]["system_notifications"]["Row"],
          "id" | "created_at" | "event_id" | "resolved_at"
        > & { id?: string; created_at?: string; event_id?: string | null; resolved_at?: string | null };
        Update: Partial<
          Database["public"]["Tables"]["system_notifications"]["Insert"]
        >;
        Relationships: [];
      };
      audit_logs: {
        Row: {
          id: string;
          actor_id: string | null;
          action: string;
          entity_type: string;
          entity_id: string;
          metadata: Json;
          created_at: string;
          request_id: string | null;
        };
        Insert: Omit<
          Database["public"]["Tables"]["audit_logs"]["Row"],
          "id" | "created_at"
        > & { id?: string; created_at?: string };
        Update: never;
        Relationships: [];
      };
    };
    Views: {
      public_events: {
        Row: {
          id: string;
          name: string;
          description: string | null;
          venue: string;
          location_map_url: string | null;
          starts_at: string;
          banner_image_url: string | null;
          additional_image_urls: string[];
          seller_legal_name: string;
          ticket_types: Json;
          gateway_fee_bearer: "organizer" | "buyer";
          keyword: string | null;
          category: "concert" | "festival" | "match" | "travels" | null;
        };
        Relationships: [];
      };
    };
    Functions: {
      create_event_draft: {
        Args: {
          p_name: string;
          p_description: string | null;
          p_venue: string;
          p_starts_at: string;
          p_ticket_types: Json;
          p_gateway_fee_bearer: "organizer" | "buyer";
          p_keyword: string;
        };
        Returns: string;
      };
      create_event_draft_idempotent: {
        Args: {
          p_name: string;
          p_description: string | null;
          p_venue: string;
          p_starts_at: string;
          p_ticket_types: Json;
          p_gateway_fee_bearer: "organizer" | "buyer";
          p_keyword: string;
          p_category: "concert" | "festival" | "match" | "travels";
          p_banner_image_url: string | null;
          p_additional_image_urls: string[];
          p_location_map_url: string | null;
          p_idempotency_key: string;
        };
        Returns: string;
      };
      update_event_draft: {
        Args: {
          p_event_id: string;
          p_name: string;
          p_description: string | null;
          p_venue: string;
          p_starts_at: string;
          p_ticket_types: Json;
          p_gateway_fee_bearer: "organizer" | "buyer";
        };
        Returns: undefined;
      };
      complete_password_change: {
        Args: Record<PropertyKey, never>;
        Returns: undefined;
      };
      create_reserved_order: {
        Args: {
          p_event_id: string;
          p_buyer_phone_e164: string;
          p_buyer_name: string | null;
          p_security_code: string;
          p_items: Json;
          p_idempotency_key: string;
          p_channel?: "web";
        };
        Returns: {
          order_id: string;
          order_reference: string;
          expires_at: string;
          subtotal_ugx: number;
          platform_fee_ugx: number;
          provider_fee_ugx: number;
          organizer_share_ugx: number;
          total_paid_ugx: number;
          disclosed_seller_name: string;
        }[];
      };
      attach_order_to_attendee: {
        Args: { p_order_id: string; p_attendee_id: string };
        Returns: undefined;
      };
      get_my_ticket_orders: {
        Args: Record<PropertyKey, never>;
        Returns: {
          order_id: string;
          order_reference: string;
          status: string;
          created_at: string;
          paid_at: string | null;
          event_name: string;
          event_id: string;
          event_starts_at: string;
          venue: string;
          ticket_count: number;
          event_status: string;
          event_ends_at: string | null;
        }[];
      };
      fulfill_paid_order: {
        Args: {
          p_order_id: string;
          p_provider_transaction_id: string;
          p_provider_reference: string;
        };
        Returns: {
          already_fulfilled: boolean;
          ticket_count: number;
          order_reference: string;
        }[];
      };
      apply_payment_dispute: {
        Args: {
          p_payment_transaction_id: string;
          p_provider_reference: string;
          p_dispute_lost?: boolean;
        };
        Returns: boolean;
      };
      apply_full_payment_refund: {
        Args: {
          p_payment_transaction_id: string;
          p_provider_reference: string;
        };
        Returns: boolean;
      };
      apply_kyc_document_retention: {
        Args: Record<PropertyKey, never>;
        Returns: number;
      };
      expire_ticket_reservations: {
        Args: Record<PropertyKey, never>;
        Returns: number;
      };
      schedule_kyc_document_retention: {
        Args: Record<PropertyKey, never>;
        Returns: number;
      };
      request_ticket_replacement: {
        Args: {
          p_ticket_code: string;
          p_phone_e164: string;
          p_security_code: string;
        };
        Returns: {
          replacement_id: string;
          old_ticket_id: string;
          fee_ugx: number;
          expires_at: string;
          result: string;
        }[];
      };
      complete_ticket_replacement: {
        Args: {
          p_old_ticket_id: string;
          p_payment_transaction_id: string;
          p_request_id?: string | null;
        };
        Returns: {
          new_ticket_id: string;
          new_ticket_code: string;
          fee_ugx: number;
        }[];
      };
      check_ticket: {
        Args: {
          p_ticket_code: string;
          p_event_id: string;
          p_channel: "web" | "sms";
          p_request_id?: string | null;
          p_usher_id?: string | null;
        };
        Returns: {
          ticket_id: string | null;
          event_id: string;
          ticket_type_name: string | null;
          result:
            | "valid"
            | "already_used"
            | "not_found"
            | "unauthorized"
            | "system_error";
        }[];
      };
      get_event_revenue: {
        Args: { p_event_id: string };
        Returns: {
          gross_face_value_ugx: string;
          platform_commission_ugx: string;
          provider_fee_ugx: string;
          organizer_net_allocated_ugx: string;
          organizer_net_settled_ugx: string;
        }[];
      };
      get_organizer_dashboard: {
        Args: Record<PropertyKey, never>;
        Returns: {
          event_count: number;
          active_event_count: number;
          issued_ticket_count: number;
          used_ticket_count: number;
          recent_events: Json;
        }[];
      };
      get_organizer_ticket_type_counts: {
        Args: Record<PropertyKey, never>;
        Returns: {
          event_id: string;
          event_name: string;
          ticket_type_id: string;
          ticket_type_name: string;
          capacity: number;
          issued_count: number;
        }[];
      };
      check_ticket_with_code: {
        Args: {
          p_ticket_code: string;
          p_event_id: string;
          p_security_code: string;
        };
        Returns: {
          ticket_id: string | null;
          event_id: string;
          ticket_type_name: string | null;
          result: string;
          security_code_matches: boolean;
        }[];
      };
      check_ticket_qr: {
        Args: {
          p_ticket_code: string;
          p_event_id: string;
          p_request_id: string;
        };
        Returns: {
          ticket_id: string | null;
          event_id: string;
          ticket_type_name: string | null;
          result: string;
        }[];
      };
      consume_api_rate_limit: {
        Args: {
          p_key_hash: string;
          p_max_requests: number;
          p_window_seconds: number;
        };
        Returns: boolean;
      };
      get_public_order_status: {
        Args: { p_reference: string };
        Returns: {
          order_reference: string;
          status: string;
          total_paid_ugx: number;
          created_at: string;
          paid_at: string | null;
        }[];
      };
      get_ledger_totals: {
        Args: { p_event_id?: string | null };
        Returns: { entry_type: string; total_ugx: string }[];
      };
      get_admin_revenue_totals: {
        Args: Record<PropertyKey, never>;
        Returns: {
          organizer_ledger_total_ugx: string;
          organizer_pesapal_fees_ugx: string;
          pasipay_net_revenue_ugx: string;
        }[];
      };
      get_payment_records: {
        Args: {
          p_event_id?: string | null;
          p_limit?: number;
          p_offset?: number;
        };
        Returns: {
          transaction_id: string;
          order_reference: string;
          event_id: string;
          event_name: string;
          amount_ugx: number;
          status: string;
          settlement_status: string;
          created_at: string;
          confirmed_at: string | null;
        }[];
      };
      assign_invited_usher: {
        Args: {
          p_actor_id: string;
          p_event_id: string;
          p_usher_id: string;
          p_request_id: string;
        };
        Returns: undefined;
      };
      assign_invited_admin: {
        Args: {
          p_actor_id: string;
          p_admin_id: string;
          p_request_id: string;
        };
        Returns: undefined;
      };
      assign_invited_chief_admin: {
        Args: {
          p_actor_id: string;
          p_admin_id: string;
          p_request_id: string;
        };
        Returns: undefined;
      };
      promote_registered_admin: {
        Args: {
          p_email: string;
          p_request_id: string;
        };
        Returns: string;
      };
      assign_registered_admin_role: {
        Args: {
          p_email: string;
          p_role: string;
          p_request_id: string;
        };
        Returns: string;
      };
      get_event_payout_candidates: {
        Args: Record<PropertyKey, never>;
        Returns: {
          event_id: string;
          event_name: string;
          organizer_id: string;
          organizer_legal_name: string;
          event_ended_at: string;
          fee_bearer: string;
          gross_amount_ugx: number;
        }[];
      };
      request_event_payout: {
        Args: {
          p_event_id: string;
          p_pesapal_fee_ugx: number;
          p_pesapal_settlement_reference: string;
          p_request_id: string;
        };
        Returns: string;
      };
      request_organizer_event_payout: {
        Args: {
          p_event_id: string;
          p_request_id: string;
        };
        Returns: string;
      };
      request_event_postponement: {
        Args: {
          p_event_id: string;
          p_requested_starts_at: string;
          p_reason: string;
          p_request_id: string;
        };
        Returns: string;
      };
      review_event_postponement: {
        Args: {
          p_postponement_id: string;
          p_decision: string;
          p_review_note: string;
          p_request_id: string;
        };
        Returns: undefined;
      };
      delete_organizer_event: {
        Args: { p_event_id: string; p_request_id: string };
        Returns: undefined;
      };
      confirm_event_payout: {
        Args: {
          p_payout_id: string;
          p_request_id: string;
        };
        Returns: undefined;
      };
      complete_event_payout: {
        Args: {
          p_payout_id: string;
          p_organizer_transfer_reference: string;
          p_request_id: string;
        };
        Returns: undefined;
      };
      remove_admin_role: {
        Args: {
          p_admin_id: string;
          p_request_id: string;
        };
        Returns: string;
      };
      resolve_system_notification: {
        Args: { p_notification_id: string; p_request_id: string };
        Returns: undefined;
      };
      revoke_organizer_usher: {
        Args: { p_assignment_id: string; p_request_id: string };
        Returns: undefined;
      };
      set_organizer_usher_access: {
        Args: { p_assignment_id: string; p_status: string; p_event_ids: string[]; p_request_id: string };
        Returns: undefined;
      };
      update_organizer_kyc_status: {
        Args: { p_organizer_id: string; p_status: string; p_request_id: string };
        Returns: undefined;
      };
    };
    Enums: {
      user_role: "attendee" | "organizer" | "usher" | "admin" | "chief_admin";
      profile_status: "active" | "suspended" | "locked";
    };
  };
};
