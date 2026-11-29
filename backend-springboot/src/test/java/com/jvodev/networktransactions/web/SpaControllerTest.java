package com.jvodev.networktransactions.web;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.forwardedUrl;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;

import com.jvodev.networktransactions.IntegrationTestBase;

class SpaControllerTest extends IntegrationTestBase {

    @ParameterizedTest
    @ValueSource(strings = {"/transactions", "/clients"})
    void forwardsAngularRoutesToIndexHtml(String route) throws Exception {
        mvc.perform(get(route))
                .andExpect(status().isOk())
                .andExpect(forwardedUrl("/index.html"));
    }
}
