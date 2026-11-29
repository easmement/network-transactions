package com.jvodev.networktransactions.web;

import org.springframework.stereotype.Controller;
import org.springframework.web.bind.annotation.GetMapping;

/**
 * In the consolidated Docker image the Angular app is served from {@code classpath:/static}. Spring Boot serves
 * {@code /} as {@code index.html} by itself; this forwards the Angular client-side routes so that reloading or
 * deep-linking {@code /transactions} or {@code /clients} also loads the app.
 */
@Controller
public class SpaController {

    @GetMapping({"/transactions", "/clients"})
    public String forwardToAngular() {
        return "forward:/index.html";
    }
}
