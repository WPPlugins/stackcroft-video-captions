<?php

/**
 * Plugin Name: Stackcroft Video Captions
 * Description: Private, browser-powered caption studio with a standalone /caption workspace.
 * Version: 0.7.45
 * Requires at least: 6.2
 * Requires PHP: 7.4
 * Author: Stackcroft
 * License: GPLv2 or later
 * Text Domain: stackcroft-video-captions
 */
if ( !defined( 'ABSPATH' ) ) {
    exit;
}
// Freemius manages the switch between Free and Premium. If Free was loaded first,
// register this Premium plugin basename instead of redeclaring the same PHP class.
if ( function_exists( 'stackcroft_video_captions_fs' ) ) {
    stackcroft_video_captions_fs()->set_basename( false, __FILE__ );
} else {
    if ( !function_exists( 'stackcroft_video_captions_fs' ) ) {
        function stackcroft_video_captions_fs() {
            global $stackcroft_video_captions_fs;
            if ( !isset( $stackcroft_video_captions_fs ) ) {
                require_once dirname( __FILE__ ) . '/vendor/freemius/start.php';
                $stackcroft_video_captions_fs = fs_dynamic_init( array(
                    'id'               => '45697',
                    'slug'             => 'stackcroft-video-captions',
                    'type'             => 'plugin',
                    'public_key'       => 'pk_75203978be01660ffbc1f49fcb888',
                    'is_premium'       => false,
                    'premium_suffix'   => 'Pro',
                    'has_addons'       => false,
                    'has_paid_plans'   => true,
                    'is_org_compliant' => true,
                    'trial'            => array(
                        'days'               => 7,
                        'is_require_payment' => false,
                    ),
                    'menu'             => array(
                        'slug'    => 'stackcroft-video-captions',
                        'support' => false,
                    ),
                    'is_live'          => true,
                ) );
            }
            return $stackcroft_video_captions_fs;
        }

        stackcroft_video_captions_fs();
        do_action( 'stackcroft_video_captions_fs_loaded' );
    }
    final class Stackcroft_Video_Captions {
        const VERSION = '0.7.45';

        const QUERY_VAR = 'stackcroft_video_captions_studio';

        public static function boot() {
            add_action( 'init', array(__CLASS__, 'register_route') );
            add_action( 'wp_loaded', array(__CLASS__, 'maybe_refresh_rewrites') );
            add_filter( 'query_vars', array(__CLASS__, 'query_vars') );
            add_action( 'template_redirect', array(__CLASS__, 'dispatch'), 0 );
            add_action( 'admin_menu', array(__CLASS__, 'admin_menu') );
            add_filter( 'plugin_action_links_' . plugin_basename( __FILE__ ), array(__CLASS__, 'plugin_links') );
        }

        public static function activate() {
            self::register_route();
            flush_rewrite_rules( false );
            update_option( 'stackcroft_video_captions_route_version', '2', false );
        }

        public static function maybe_refresh_rewrites() {
            if ( '2' !== get_option( 'stackcroft_video_captions_route_version' ) ) {
                flush_rewrite_rules( false );
                update_option( 'stackcroft_video_captions_route_version', '2', false );
            }
        }

        public static function deactivate() {
            delete_option( 'stackcroft_video_captions_route_version' );
            delete_option( 'rewrite_rules' );
        }

        public static function register_route() {
            add_rewrite_rule( '^caption/?$', 'index.php?' . self::QUERY_VAR . '=1', 'top' );
        }

        public static function query_vars( $vars ) {
            $vars[] = self::QUERY_VAR;
            return $vars;
        }

        public static function url() {
            return home_url( '/caption/' );
        }

        public static function plugin_links( $links ) {
            array_unshift( $links, '<a href="' . esc_url( self::url() ) . '">' . esc_html__( 'Open studio', 'stackcroft-video-captions' ) . '</a>' );
            return $links;
        }

        public static function admin_menu() {
            add_menu_page(
                __( 'Caption Studio', 'stackcroft-video-captions' ),
                __( 'Caption Studio', 'stackcroft-video-captions' ),
                'manage_options',
                'stackcroft-video-captions',
                array(__CLASS__, 'admin_screen'),
                'none',
                65
            );
        }

        public static function admin_screen() {
            if ( !current_user_can( 'manage_options' ) ) {
                wp_die( esc_html__( 'You are not allowed to access this page.', 'stackcroft-video-captions' ) );
            }
            echo '<div class="wrap"><h1>Stackcroft Video Captions</h1>';
            echo '<p>Your videos and projects are processed in your browser.</p>';
            echo '<p><a class="button button-primary" href="' . esc_url( self::url() ) . '">Open Caption Studio</a></p>';
            if ( !self::has_pro() ) {
                $fs = stackcroft_video_captions_fs();
                echo '<p><a class="button" href="' . esc_url( $fs->get_upgrade_url() ) . '">View Pro plans / Upgrade</a> ';
                if ( $fs->is_trial() ) {
                    echo '<a class="button button-primary" href="' . esc_url( $fs->get_account_url() ) . '">Trial active — manage trial / download Pro</a>';
                } elseif ( !$fs->is_trial_utilized() ) {
                    echo '<a class="button button-primary" href="' . esc_url( $fs->get_trial_url() ) . '">Start 7-day free trial (no card)</a>';
                }
                echo '</p>';
            }
            echo '</div>';
        }

        public static function has_pro() {
            $allowed = false;
            return $allowed;
        }

        public static function dispatch() {
            if ( '1' !== (string) get_query_var( self::QUERY_VAR ) ) {
                return;
            }
            nocache_headers();
            header( 'X-Robots-Tag: noindex, nofollow, noarchive', true );
            header( 'Referrer-Policy: no-referrer', true );
            send_frame_options_header();
            header( 'X-Content-Type-Options: nosniff', true );
            $error = '';
            $method = ( isset( $_SERVER['REQUEST_METHOD'] ) && is_string( $_SERVER['REQUEST_METHOD'] ) ? sanitize_text_field( wp_unslash( $_SERVER['REQUEST_METHOD'] ) ) : '' );
            if ( 'POST' === $method && !is_user_logged_in() && isset( $_POST['stackcroft_video_captions_login'] ) ) {
                if ( !isset( $_POST['stackcroft_video_captions_login_nonce'] ) || !is_string( $_POST['stackcroft_video_captions_login_nonce'] ) || !wp_verify_nonce( sanitize_text_field( wp_unslash( $_POST['stackcroft_video_captions_login_nonce'] ) ), 'stackcroft_video_captions_login' ) ) {
                    $error = 'Security verification failed. Reload the page and try again.';
                } else {
                    // Let WordPress read its native log, pwd and rememberme fields.
                    // Do not alter password bytes; core handles credential validation and authentication.
                    $user = wp_signon( array(), is_ssl() );
                    if ( is_wp_error( $user ) ) {
                        $error = 'The login details could not be verified.';
                    } elseif ( !user_can( $user, 'manage_options' ) ) {
                        wp_set_current_user( $user->ID );
                        wp_logout();
                        $error = 'This studio is restricted to WordPress administrators.';
                    } else {
                        wp_safe_redirect( self::url() );
                        exit;
                    }
                }
            }
            $logged_in = is_user_logged_in();
            $authorized = $logged_in && current_user_can( 'manage_options' );
            $asset_url = plugin_dir_url( __FILE__ ) . 'assets/';
            $has_pro = $authorized && self::has_pro();
            $upgrade_url = ( $authorized ? stackcroft_video_captions_fs()->get_upgrade_url() : '' );
            $trial_url = ( $authorized ? stackcroft_video_captions_fs()->get_trial_url() : '' );
            $trial_active = $authorized && stackcroft_video_captions_fs()->is_trial();
            $show_trial_cta = $authorized && !$trial_active && !stackcroft_video_captions_fs()->is_trial_utilized();
            $account_url = ( $authorized ? stackcroft_video_captions_fs()->get_account_url() : '' );
            $worker_file = 'asr-worker.js';
            $template_file = 'templates/studio.php';
            $studio_script = 'studio.js';
            $config = array(
                'version'   => self::VERSION,
                'siteName'  => get_bloginfo( 'name' ),
                'studioUrl' => self::url(),
                'workerUrl' => $asset_url . $worker_file . '?v=' . self::VERSION,
            );
            // This standalone workspace deliberately has no theme header/footer.
            // Enqueue WordPress handles, then print only those handles in the template.
            wp_enqueue_style(
                'stackcroft-video-captions-studio',
                $asset_url . 'studio.css',
                array(),
                self::VERSION
            );
            if ( $authorized ) {
                wp_enqueue_script(
                    'stackcroft-video-captions-engine',
                    $asset_url . 'caption-engine.js',
                    array(),
                    self::VERSION,
                    false
                );
                wp_enqueue_script(
                    'stackcroft-video-captions-app',
                    $asset_url . $studio_script,
                    array('stackcroft-video-captions-engine'),
                    self::VERSION,
                    false
                );
                wp_add_inline_script( 'stackcroft-video-captions-engine', 'window.SCC_CONFIG = ' . wp_json_encode( $config, JSON_HEX_TAG | JSON_HEX_AMP | JSON_HEX_APOS | JSON_HEX_QUOT ) . ';', 'before' );
            }
            include plugin_dir_path( __FILE__ ) . $template_file;
            exit;
        }

    }

    register_activation_hook( __FILE__, array('Stackcroft_Video_Captions', 'activate') );
    register_deactivation_hook( __FILE__, array('Stackcroft_Video_Captions', 'deactivate') );
    Stackcroft_Video_Captions::boot();
}